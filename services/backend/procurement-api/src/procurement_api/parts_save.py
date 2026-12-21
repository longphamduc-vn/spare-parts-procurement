"""Saving the shared parts data (docs/plans/ebom-plan.md, sections 4.2 and 5): part groups, the part
group of each code, item models and substitute groups (``substitute_save``).

Part groups and item models need ``parts.edit``; substitute groups, and the EBOM rows a group
change moves, ``replenishment.substitute.edit``. A code's part group is named in the save (case
ignored), so a group created in the same save can be given at once. The answer lists the processes
that use the codes changed, which the screen shows before the real save.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.ebom_access import PARTS_EDIT, SUBSTITUTE_EDIT, check_can
from procurement_api.ebom_changes import (
    Change,
    Effects,
    Problems,
    SaveMeta,
    SaveResult,
    commit_changes,
    stale,
)
from procurement_api.ebom_save import known_items
from procurement_api.models import (
    EbomProcessItem,
    EbomReqPartGroup,
    EbomRow,
    ItemModel,
    ItemPart,
    PartGroup,
    ProductionModel,
    SubstituteGroup,
)
from procurement_api.parts_index import load_groups
from procurement_api.requisitions import Actor
from procurement_api.substitute_save import (
    GroupContext,
    GroupData,
    RowChoice,
    group_changes,
    row_changes,
)

NAME_MAX = 100


@dataclass(frozen=True)
class PartGroupData:
    #: None: a new group.
    id: int | None
    name: str
    note: str = ""
    updated_at: str | None = None
    category: str = ""


@dataclass(frozen=True)
class ItemPartData:
    item: str
    #: Name of the part group, as it will be after the save.
    group: str
    updated_at: str | None = None


@dataclass
class PartsChange:
    part_groups: list[PartGroupData] = field(default_factory=list)
    part_group_deletes: list[int] = field(default_factory=list)
    item_parts: list[ItemPartData] = field(default_factory=list)
    item_part_deletes: list[str] = field(default_factory=list)
    #: (code, model) pairs.
    model_adds: list[tuple[str, str]] = field(default_factory=list)
    model_removes: list[tuple[str, str]] = field(default_factory=list)
    groups: list[GroupData] = field(default_factory=list)
    #: (id, version read).
    group_deletes: list[tuple[str, int]] = field(default_factory=list)
    row_choices: list[RowChoice] = field(default_factory=list)

    def shared(self) -> bool:
        return bool(self.part_groups or self.part_group_deletes or self.item_parts or self.item_part_deletes
                    or self.model_adds or self.model_removes)

    def substitutes(self) -> bool:
        return bool(self.groups or self.group_deletes or self.row_choices)


@dataclass
class _Parts:
    groups: dict[int, PartGroup]
    items: dict[str, ItemPart]
    #: Part group name (lower case) -> id after the save; negative: created by it.
    names: dict[str, int]
    known: set[str]


def _code(value: str) -> str:
    return value.strip().upper()


def _group_changes(parts: _Parts, change: PartsChange, problems: Problems) -> list[Change]:
    out: list[Change] = []
    changing = {d.id for d in change.part_groups if d.id is not None} | set(change.part_group_deletes)
    parts.names = {g.name.lower(): g.id for g in parts.groups.values() if g.id not in changing}
    temp = 0
    for d in change.part_groups:
        name = d.name.strip()
        stored = parts.groups.get(d.id) if d.id is not None else None
        if not name or len(name) > NAME_MAX:
            problems.add(name or str(d.id), "name", "REQUIRED", f"A part group needs a name of 1 to {NAME_MAX} characters.")
            continue
        if d.id is not None and (stored is None or stale(stored, d.updated_at)):
            problems.add(name, None, "CONFLICT", f"Part group {name} changed or went since it was read. Reload it.")
            continue
        if d.id is None:
            temp -= 1
        gid = d.id if d.id is not None else temp
        if parts.names.get(name.lower(), gid) != gid:
            problems.add(name, "name", "DUPLICATE_NAME", f"There is already a part group {name}.")
            continue
        parts.names[name.lower()] = gid
        if len(category := d.category.strip()) > NAME_MAX:
            problems.add(name, "category", "INVALID", f"A category has at most {NAME_MAX} characters.")
            continue
        old = None if stored is None else {"name": stored.name, "category": stored.category, "note": stored.note}
        if old != (new := {"name": name, "category": category, "note": d.note.strip()}):
            out.append(Change("part_group", {"id": gid}, old, new))
    return out


def _item_part_changes(parts: _Parts, change: PartsChange, problems: Problems) -> list[Change]:
    out: list[Change] = []
    sent = set()
    for d in change.item_parts:
        code, gid = _code(d.item), parts.names.get(d.group.strip().lower())
        stored = parts.items.get(code)
        sent.add(code)
        if code not in parts.known:
            problems.add(code, "item", "ITEM_UNKNOWN", f"{code} is not in the item catalogue.")
        elif gid is None:
            problems.add(code, "group", "UNKNOWN_PART_GROUP", f"There is no part group {d.group.strip()}.")
        elif (stored is None) != (d.updated_at is None) or (stored is not None and stale(stored, d.updated_at)):
            problems.add(code, None, "CONFLICT", f"The part group of {code} changed since it was read. Reload it.")
        elif stored is None or stored.part_group_id != gid:
            old = None if stored is None else {"part_group_id": stored.part_group_id}
            out.append(Change("item_part", {"item": code}, old, {"part_group_id": gid}, item=code))
    for code in map(_code, change.item_part_deletes):
        if code in sent or (stored := parts.items.get(code)) is None:
            problems.add(code, None, "NOT_FOUND", f"{code} has no part group to remove.")
            continue
        out.append(Change("item_part", {"item": code}, {"part_group_id": stored.part_group_id}, None, item=code))
    return out


def _check_group_deletes(parts: _Parts, change: PartsChange, problems: Problems, used: set[int]) -> list[Change]:
    """Deleted part groups: no code may keep them after the save, and no required type uses them."""
    moving = {_code(d.item) for d in change.item_parts} | {_code(c) for c in change.item_part_deletes}
    out: list[Change] = []
    for gid in dict.fromkeys(change.part_group_deletes):
        stored = parts.groups.get(gid)
        if stored is None:
            problems.add(str(gid), None, "NOT_FOUND", f"Part group {gid} not found.")
            continue
        kept = [c for c, p in parts.items.items() if p.part_group_id == gid and c not in moving]
        if kept or gid in used:
            what = f"{len(kept)} codes" if kept else "required types"
            problems.add(stored.name, None, "IN_USE", f"Part group {stored.name} is used by {what}: move those first.")
            continue
        out.append(Change("part_group", {"id": gid},
                          {"name": stored.name, "category": stored.category, "note": stored.note}, None))
    return out


async def _model_changes(db: AsyncSession, change: PartsChange, known: set[str], problems: Problems) -> list[Change]:
    models = set(await db.scalars(select(ProductionModel.model_code).distinct()))
    stored = {(m.item, m.model_code) for m in await db.scalars(select(ItemModel))}
    out: list[Change] = []
    for code, model in dict.fromkeys((_code(c), m.strip()) for c, m in change.model_adds):
        if code not in known:
            problems.add(code, "item", "ITEM_UNKNOWN", f"{code} is not in the item catalogue.")
        elif model not in models:
            problems.add(f"{code}|{model}", "model_code", "UNKNOWN_MODEL", f"{model} is not a model of Settings › Models.")
        elif (code, model) in stored:
            problems.add(f"{code}|{model}", None, "EXISTS", f"{code} already has model {model}.")
        else:
            out.append(Change("item_model", {"item": code, "model_code": model}, None, {}, item=code))
    for code, model in dict.fromkeys((_code(c), m.strip()) for c, m in change.model_removes):
        if (code, model) not in stored:
            problems.add(f"{code}|{model}", None, "NOT_FOUND", f"{code} does not have model {model}.")
        else:
            out.append(Change("item_model", {"item": code, "model_code": model}, {}, None, item=code))
    return out


async def _load_parts(db: AsyncSession, change: PartsChange) -> _Parts:
    codes = {_code(d.item) for d in change.item_parts} | {_code(c) for c, _m in change.model_adds}
    return _Parts(groups={g.id: g for g in await db.scalars(select(PartGroup))},
                  items={p.item: p for p in await db.scalars(select(ItemPart))}, names={},
                  known=await known_items(db, codes))


async def _substitute_changes(db: AsyncSession, actor: Actor, change: PartsChange,
                              problems: Problems) -> list[Change]:
    stored = {g.id: g for g in await db.scalars(select(SubstituteGroup))}
    ctx = GroupContext(before=await load_groups(db), stored=stored, user_label=actor.label)
    changes, diff = group_changes(ctx, change.groups, change.group_deletes, problems)
    moved = await row_changes(db, diff, change.row_choices, problems)
    added = {c.item for c in moved if c.new is not None}
    for code in sorted(added - await known_items(db, added)):
        problems.add(code, "item", "ITEM_UNKNOWN", f"{code} is not in the item catalogue: look it up before moving rows to it.")
    return changes + moved


async def parts_effects(db: AsyncSession, changes: list[Change]) -> Effects:
    """The processes using the codes changed, and how many targets hold them."""
    codes = sorted({c.item for c in changes if c.item})
    if not codes:
        return Effects()
    rows = (await db.execute(select(EbomRow.process_code, EbomRow.target_code).where(EbomRow.item.in_(codes)))).all()
    items = await db.scalars(select(EbomProcessItem.process_code).where(EbomProcessItem.item.in_(codes)))
    processes = {p for p, _t in rows} | set(items) | {c.process_code for c in changes if c.process_code}
    return Effects(targets=len({(p, t) for p, t in rows}), processes=sorted(processes))


async def parts_changes(db: AsyncSession, actor: Actor, change: PartsChange, problems: Problems) -> list[Change]:
    """The changes of a parts save, its problems added to ``problems`` (permissions checked)."""
    if change.shared():
        check_can(actor, PARTS_EDIT)
    if change.substitutes():
        check_can(actor, SUBSTITUTE_EDIT)
    parts = await _load_parts(db, change)
    used = set(await db.scalars(select(EbomReqPartGroup.part_group_id)))
    return [*_group_changes(parts, change, problems), *_item_part_changes(parts, change, problems),
            *_check_group_deletes(parts, change, problems, used),
            *await _model_changes(db, change, parts.known, problems),
            *await _substitute_changes(db, actor, change, problems)]


async def save_parts(db: AsyncSession, actor: Actor, change: PartsChange, meta: SaveMeta) -> SaveResult:
    problems = Problems()
    changes = await parts_changes(db, actor, change, problems)
    problems.raise_if_any("parts data")
    effects = await parts_effects(db, changes)
    if meta.dry_run or not changes:
        return SaveResult(None, len(changes), [], effects)
    return SaveResult(await commit_changes(db, changes, meta), len(changes), [], effects)
