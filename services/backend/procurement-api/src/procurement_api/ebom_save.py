"""Saving the EBOM of a process: its codes, rows and required types (docs/plans/ebom-plan.md, section 5).

A save is checked as a whole against the data as it will be after it: one problem and nothing is
saved. A row is new when sent without ``updated_at`` (refused if it exists: reload) and changed
when sent with the ``updated_at`` it was read with (refused if someone saved it since). A dry run
answers the effects and warnings without writing.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.ebom_access import check_process
from procurement_api.ebom_changes import (
    Change,
    Effects,
    Problems,
    SaveMeta,
    SaveResult,
    Values,
    commit_changes,
    stale,
)
from procurement_api.ebom_eval import (
    RowRef,
    category_names,
    load_req_types,
    related_duplicates,
    unmodelled_variants,
)
from procurement_api.ebom_req_save import ReqContext, ReqTypeData, req_type_changes
from procurement_api.ebom_targets import Target, load_targets
from procurement_api.errors import NotFoundError
from procurement_api.models import EbomProcessItem, EbomReqType, EbomRow, Item, ItemStatus, Process
from procurement_api.parts_index import PartsIndex, load_parts
from procurement_api.requisitions import Actor


@dataclass(frozen=True)
class RowData:
    target_code: str
    item: str
    qty: int
    note: str = ""
    #: ``updated_at`` as read; None: a new row.
    updated_at: str | None = None


@dataclass(frozen=True)
class ItemData:
    item: str
    note: str = ""
    updated_at: str | None = None


@dataclass
class ProcessChange:
    rows: list[RowData] = field(default_factory=list)
    #: (target, code) of rows to delete.
    row_deletes: list[tuple[str, str]] = field(default_factory=list)
    items: list[ItemData] = field(default_factory=list)
    item_deletes: list[str] = field(default_factory=list)
    req_types: list[ReqTypeData] = field(default_factory=list)
    req_type_deletes: list[int] = field(default_factory=list)


@dataclass
class _State:
    process: str
    targets: dict[str, Target]
    rows: dict[tuple[str, str], EbomRow]
    items: dict[str, EbomProcessItem]
    types: dict[int, EbomReqType]
    parts: PartsIndex
    known_items: set[str]
    categories: dict[str, str]
    links: dict[int, tuple[set[str], set[int], set[str]]] = field(default_factory=dict)


def _code(value: str) -> str:
    return value.strip().upper()


def cleaned(change: ProcessChange) -> ProcessChange:
    """Codes and targets upper-cased and trimmed."""
    return ProcessChange(
        rows=[RowData(_code(r.target_code), _code(r.item), r.qty, r.note.strip(), r.updated_at) for r in change.rows],
        row_deletes=[(_code(t), _code(i)) for t, i in change.row_deletes],
        items=[ItemData(_code(i.item), i.note.strip(), i.updated_at) for i in change.items],
        item_deletes=[_code(i) for i in change.item_deletes],
        req_types=[ReqTypeData(t.id, t.name.strip(), t.note.strip(), tuple(c.strip() for c in t.categories),
                               t.part_groups, tuple(_code(x) for x in t.targets), t.updated_at)
                   for t in change.req_types],
        req_type_deletes=list(change.req_type_deletes),
    )


async def known_items(db: AsyncSession, codes: set[str]) -> set[str]:
    wanted = sorted(codes)
    out: set[str] = set()
    for start in range(0, len(wanted), 500):
        out.update(await db.scalars(select(Item.item).where(Item.item.in_(wanted[start:start + 500]))))
    return out


async def _load_state(db: AsyncSession, process: str, change: ProcessChange) -> _State:
    rows = await db.scalars(select(EbomRow).where(EbomRow.process_code == process))
    items = await db.scalars(select(EbomProcessItem).where(EbomProcessItem.process_code == process))
    types = await db.scalars(select(EbomReqType).where(EbomReqType.process_code == process))
    state = _State(
        process=process, targets=await load_targets(db, process),
        rows={(r.target_code, r.item): r for r in rows}, items={i.item: i for i in items},
        types={t.id: t for t in types}, parts=await load_parts(db),
        known_items=await known_items(db, {r.item for r in change.rows} | {i.item for i in change.items}),
        categories=await category_names(db),
    )
    for rid, t in (await load_req_types(db, process)).items():
        state.links[rid] = (t.categories, t.part_groups, set(t.targets))
    return state


def _row_change(process: str, key: tuple[str, str], old: Values | None, new: Values | None) -> Change:
    target, item = key
    return Change("ebom_row", {"process_code": process, "target_code": target, "item": item}, old, new,
                  process_code=process, target_code=target, item=item)


def _refs_ok(state: _State, target: str | None, item: str, problems: Problems) -> bool:
    label = f"{target}|{item}" if target else item
    ok = True
    if target is not None and target not in state.targets:
        problems.add(label, "target_code", "TARGET_UNKNOWN",
                     f"{target} is not a machine, unit or assembly of process {state.process}.")
        ok = False
    if item not in state.known_items:
        problems.add(label, "item", "ITEM_UNKNOWN", f"{item} is not in the item catalogue: look it up in EMS first.")
        ok = False
    return ok


def _row_upsert(state: _State, r: RowData, problems: Problems) -> Change | None:
    key, label = (r.target_code, r.item), f"{r.target_code}|{r.item}"
    stored = state.rows.get(key)
    new = {"qty": r.qty, "note": r.note}
    if r.updated_at is None:
        if stored is not None:
            problems.add(label, None, "EXISTS", f"{r.item} is already on {r.target_code}: reload the EBOM.")
            return None
        return _row_change(state.process, key, None, new)
    if stored is None:
        problems.add(label, None, "NOT_FOUND", f"{r.item} is no longer on {r.target_code}: reload the EBOM.")
        return None
    if stale(stored, r.updated_at):
        problems.add(label, None, "CONFLICT", f"{r.item} on {r.target_code} was changed by "
                                              f"{stored.updated_by or 'someone'} since it was read. Reload it.")
        return None
    old = {"qty": stored.qty, "note": stored.note}
    return _row_change(state.process, key, old, new) if old != new else None


def _row_changes(state: _State, change: ProcessChange, problems: Problems) -> list[Change]:
    out: list[Change] = []
    seen: set[tuple[str, str]] = set()
    for r in change.rows:
        key = (r.target_code, r.item)
        if key in seen:
            problems.add(f"{r.target_code}|{r.item}", None, "DUPLICATE", f"{r.item} on {r.target_code} is twice in the save.")
            continue
        seen.add(key)
        if _refs_ok(state, r.target_code, r.item, problems) and (ch := _row_upsert(state, r, problems)):
            out.append(ch)
    for key in change.row_deletes:
        label = "|".join(key)
        if key in seen:
            problems.add(label, None, "DUPLICATE", f"{key[1]} on {key[0]} is both saved and deleted.")
        elif (stored := state.rows.get(key)) is None:
            problems.add(label, None, "NOT_FOUND", f"{key[1]} is not on {key[0]}.")
        else:
            out.append(_row_change(state.process, key, {"qty": stored.qty, "note": stored.note}, None))
        seen.add(key)
    return out


def _item_change(process: str, item: str, old: Values | None, new: Values | None) -> Change:
    return Change("ebom_process_item", {"process_code": process, "item": item}, old, new,
                  process_code=process, item=item)


def _item_upsert(state: _State, i: ItemData, problems: Problems) -> Change | None:
    stored = state.items.get(i.item)
    if i.updated_at is None:
        if stored is not None:
            problems.add(i.item, None, "EXISTS", f"{i.item} is already a code of {state.process}: reload the EBOM.")
            return None
        return _item_change(state.process, i.item, None, {"note": i.note})
    if stored is None or stale(stored, i.updated_at):
        problems.add(i.item, None, "CONFLICT", f"{i.item} of {state.process} changed since it was read. Reload it.")
        return None
    return _item_change(state.process, i.item, {"note": stored.note}, {"note": i.note}) if stored.note != i.note else None


def _item_changes(state: _State, change: ProcessChange, problems: Problems) -> list[Change]:
    out: list[Change] = []
    seen: set[str] = set()
    for i in change.items:
        if i.item in seen:
            problems.add(i.item, None, "DUPLICATE", f"{i.item} is twice in the save.")
            continue
        seen.add(i.item)
        if _refs_ok(state, None, i.item, problems) and (ch := _item_upsert(state, i, problems)):
            out.append(ch)
    for code in change.item_deletes:
        if code in seen:
            problems.add(code, None, "DUPLICATE", f"{code} is both saved and deleted.")
        elif (stored := state.items.get(code)) is None:
            problems.add(code, None, "NOT_FOUND", f"{code} is not a code of {state.process}.")
        else:
            out.append(_item_change(state.process, code, {"note": stored.note}, None))
        seen.add(code)
    return out


def _check_families(state: _State, change: ProcessChange, problems: Problems) -> None:
    """One row per substitute family on a target, one code of the process per family."""
    rows = set(state.rows) - set(change.row_deletes) | {(r.target_code, r.item) for r in change.rows}
    touched = {r.target_code for r in change.rows}
    seen: dict[tuple[str, str], str] = {}
    for target, item in sorted(rows):
        if target not in touched:
            continue
        key = (target, state.parts.family_key(item))
        if key in seen:
            problems.add(f"{target}|{item}", "item", "SUBSTITUTE_SHARED",
                         f"{item} and {seen[key]} are substitutes: one row on {target} holds both.")
        seen[key] = item
    items = set(state.items) - set(change.item_deletes) | {i.item for i in change.items}
    families: dict[str, str] = {}
    for item in sorted(items):
        family = state.parts.family_key(item)
        if family in families and item in {i.item for i in change.items}:
            problems.add(item, "item", "SUBSTITUTE_SHARED",
                         f"{item} and {families[family]} are substitutes: one code of the process holds both.")
        families.setdefault(family, item)


async def _status_warnings(db: AsyncSession, codes: set[str]) -> list[Values]:
    if not codes:
        return []
    stmt = select(ItemStatus).where(ItemStatus.item.in_(sorted(codes)))
    out: list[Values] = []
    for s in await db.scalars(stmt):
        if s.stop_po or s.disuse:
            status = "Stop PO" if s.stop_po else "disuse"
            out.append({"key": s.item, "field": "item", "code": "ITEM_STOPPED",
                        "message": f"{s.item} is {status}: its stock is used up, then a substitute is bought."})
    return out


async def _warnings(db: AsyncSession, state: _State, change: ProcessChange) -> list[Values]:
    out = await _status_warnings(db, {r.item for r in change.rows} | {i.item for i in change.items})
    rows = [RowRef(t, i) for t, i in set(state.rows) - set(change.row_deletes)] + \
        [RowRef(r.target_code, r.item) for r in change.rows if (r.target_code, r.item) not in state.rows]
    touched = [RowRef(r.target_code, r.item) for r in change.rows]
    for r, other in related_duplicates(touched, rows, state.parts):
        out.append({"key": f"{r.target_code}|{r.item}", "field": "target_code", "code": "ALSO_RELATED",
                    "message": f"{r.item} (or a substitute) is also on {other.target_code}: it would count twice."})
    for target, group, codes in unmodelled_variants({r.target_code for r in change.rows}, rows, state.parts):
        out.append({"key": target, "field": "item", "code": "VARIANTS_WITHOUT_MODEL",
                    "message": f"{', '.join(codes)} ({group}) on {target} have no production model: each counts."})
    return out


def _req_context(state: _State) -> ReqContext:
    return ReqContext(process=state.process, types=state.types, links=state.links, targets=set(state.targets),
                      categories=state.categories, part_groups=set(state.parts.part_group_names))


def _effects(state: _State, changes: list[Change]) -> Effects:
    targets = {c.target_code for c in changes if c.target_code}
    lines = {state.targets[t].line_id for t in targets if t in state.targets} - {""}
    return Effects(targets=len(targets), lines=sorted(lines), processes=[state.process] if changes else [])


async def save_process(db: AsyncSession, actor: Actor, process_code: str, change: ProcessChange,
                       meta: SaveMeta) -> SaveResult:
    process = _code(process_code)
    check_process(actor, process)
    if await db.get(Process, process) is None:
        raise NotFoundError(f"Process {process} not found.", code="EBOM_PROCESS_NOT_FOUND")
    change = cleaned(change)
    state = await _load_state(db, process, change)
    problems = Problems()
    changes = [*_row_changes(state, change, problems), *_item_changes(state, change, problems),
               *req_type_changes(_req_context(state), change.req_types, change.req_type_deletes, problems)]
    _check_families(state, change, problems)
    problems.raise_if_any(f"EBOM of {process}")
    warnings = await _warnings(db, state, change)
    effects = _effects(state, changes)
    if meta.dry_run or not changes:
        return SaveResult(None, len(changes), warnings, effects)
    return SaveResult(await commit_changes(db, changes, meta), len(changes), warnings, effects)
