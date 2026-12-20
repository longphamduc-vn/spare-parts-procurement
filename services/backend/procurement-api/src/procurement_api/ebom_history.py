"""History of the EBOM and parts saves, and undoing a save (docs/plans/ebom-plan.md, sections 4.4
and 8.5).

The history lists saves, newest first, with their changes; filters keep the saves that have a change
of the process, of the target or a target under it, of the code, or the one save asked for.

An undo writes the reversed changes of a save as a new save (reason ``CORRECTION``, ``undo_of`` the
save undone; a save is undone once at most). Every change must still hold the value the save gave
it, else the undo is refused with the rows changed since. It needs the permissions of its changes:
``substitute_*`` changes, and the rows a substitute save moved, the substitute right; parts data,
``parts.edit``; the rest, ``ebom.edit`` over each process.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ColumnElement

from procurement_api.ebom_access import (
    EBOM_EDIT,
    PARTS_EDIT,
    SUBSTITUTE_EDIT,
    check_can,
    check_process,
)
from procurement_api.ebom_changes import (
    Change,
    Effects,
    Problems,
    SaveMeta,
    SaveResult,
    commit_changes,
    current,
    key_of,
)
from procurement_api.ebom_targets import line_of
from procurement_api.errors import AppError, ConflictError, NotFoundError
from procurement_api.models import EbomChange, EbomSave, Person
from procurement_api.requisitions import Actor

UNDO_REASON = "CORRECTION"
_PARTS = ("part_group", "item_part", "item_model")
_SUBSTITUTES = ("substitute_group", "substitute_member")


@dataclass(frozen=True)
class HistoryFilter:
    process: str = ""
    #: The target and the targets under it.
    target: str = ""
    item: str = ""
    save: str = ""
    limit: int = 50
    offset: int = 0


@dataclass
class ChangeView:
    entity: str
    entity_key: str
    process_code: str
    target_code: str
    item: str
    old_value: dict[str, Any] | None
    new_value: dict[str, Any] | None


@dataclass
class SaveView:
    id: str
    changed_by: str
    #: Name of the person with that employee number, when known.
    changed_by_name: str
    changed_at: datetime
    reason: str
    note: str
    undo_of: str | None
    #: The save that undid this one.
    undone_by: str | None
    #: Its changes that match the filter; ``change_count`` counts them all.
    changes: list[ChangeView]
    change_count: int


@dataclass
class HistoryPage:
    items: list[SaveView]
    total: int


def _conditions(f: HistoryFilter) -> list[ColumnElement[bool]]:
    out: list[ColumnElement[bool]] = []
    if f.process:
        out.append(EbomChange.process_code == f.process.strip().upper())
    if f.target:
        out.append(EbomChange.target_code.startswith(f.target.strip().upper(), autoescape=True))
    if f.item:
        out.append(EbomChange.item == f.item.strip().upper())
    if f.save:
        out.append(EbomChange.save_id == f.save.strip())
    return out


async def _names(db: AsyncSession, numbers: set[str]) -> dict[str, str]:
    if not numbers:
        return {}
    stmt = select(Person.employee_no, Person.name).where(Person.employee_no.in_(sorted(numbers)))
    return {number: name for number, name in await db.execute(stmt)}


async def history(db: AsyncSession, f: HistoryFilter) -> HistoryPage:
    conditions = _conditions(f)
    matching = select(EbomChange.save_id).where(*conditions).distinct()
    total = await db.scalar(select(func.count()).select_from(EbomSave).where(EbomSave.id.in_(matching))) or 0
    saves = list(await db.scalars(select(EbomSave).where(EbomSave.id.in_(matching))
                                  .order_by(EbomSave.changed_at.desc(), EbomSave.id.desc())
                                  .limit(f.limit).offset(f.offset)))
    ids = [s.id for s in saves]
    changes: dict[str, list[ChangeView]] = {i: [] for i in ids}
    for c in await db.scalars(select(EbomChange).where(EbomChange.save_id.in_(ids), *conditions).order_by(EbomChange.id)):
        changes[c.save_id].append(ChangeView(c.entity, c.entity_key, c.process_code, c.target_code, c.item,
                                             c.old_value, c.new_value))
    counts = {sid: n for sid, n in await db.execute(select(EbomChange.save_id, func.count())
                                                    .where(EbomChange.save_id.in_(ids)).group_by(EbomChange.save_id))}
    undone = {of: sid for of, sid in await db.execute(select(EbomSave.undo_of, EbomSave.id)
                                                      .where(EbomSave.undo_of.in_(ids)))}
    names = await _names(db, {s.changed_by for s in saves})
    return HistoryPage([SaveView(s.id, s.changed_by, names.get(s.changed_by, ""), s.changed_at, s.reason, s.note,
                                 s.undo_of, undone.get(s.id), changes[s.id], counts.get(s.id, 0)) for s in saves],
                       total)


def _check_rights(actor: Actor, changes: list[Change]) -> None:
    substitute_save = any(ch.entity in _SUBSTITUTES for ch in changes)
    processes: set[str] = set()
    for ch in changes:
        if ch.entity in _SUBSTITUTES or (substitute_save and ch.entity == "ebom_row"):
            check_can(actor, SUBSTITUTE_EDIT)
        elif ch.entity in _PARTS:
            check_can(actor, PARTS_EDIT)
        else:
            processes.add(ch.process_code)
    if processes:
        check_can(actor, EBOM_EDIT)
    for process in sorted(processes):
        check_process(actor, process)


def _label(ch: Change) -> str:
    where = f" on {ch.target_code}" if ch.target_code else ""
    return f"{ch.entity.replace('_', ' ')} {ch.item or ch.entity_key()}{where}"


def _effects(changes: list[Change]) -> Effects:
    targets = {(c.process_code, c.target_code) for c in changes if c.target_code}
    return Effects(targets=len(targets), lines=sorted({line_of(t) for _p, t in targets} - {""}),
                   processes=sorted({c.process_code for c in changes if c.process_code}))


async def _load(db: AsyncSession, save_id: str) -> tuple[EbomSave, list[Change]]:
    save = await db.get(EbomSave, save_id)
    if save is None:
        raise NotFoundError(f"Save {save_id} not found.", code="EBOM_SAVE_NOT_FOUND")
    if (undone_by := await db.scalar(select(EbomSave.id).where(EbomSave.undo_of == save_id))) is not None:
        raise ConflictError(f"This save was undone already (save {undone_by}).", code="EBOM_ALREADY_UNDONE")
    rows = await db.scalars(select(EbomChange).where(EbomChange.save_id == save_id).order_by(EbomChange.id))
    return save, [Change(r.entity, key_of(r.entity, r.entity_key), r.old_value, r.new_value,
                         process_code=r.process_code, target_code=r.target_code, item=r.item) for r in rows]


async def undo(db: AsyncSession, actor: Actor, save_id: str, note: str = "", dry_run: bool = False) -> SaveResult:
    save, changes = await _load(db, save_id)
    _check_rights(actor, changes)
    problems = Problems()
    for ch in changes:
        if await current(db, ch) != ch.new:
            problems.add(ch.entity_key(), ch.entity, "CHANGED_SINCE", f"{_label(ch)} changed after this save.")
    if problems.items:
        raise AppError(f"{len(problems.items)} row(s) changed after this save: it cannot be undone.",
                       code="EBOM_UNDO_REFUSED", status_code=409, extra={"errors": problems.items})
    inverse = [ch.inverse() for ch in changes]
    effects = _effects(inverse)
    if dry_run or not inverse:
        return SaveResult(None, len(inverse), [], effects)
    text = note.strip() or f"Undo of the {save.reason} save of {save.changed_at:%Y-%m-%d %H:%M}"
    meta = SaveMeta(UNDO_REASON, text, actor.employee_id or actor.sso_id)
    return SaveResult(await commit_changes(db, inverse, meta, undo_of=save_id), len(inverse), [], effects)
