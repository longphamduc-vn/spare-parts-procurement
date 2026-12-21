"""Applying and recording EBOM and parts changes (docs/plans/ebom-plan.md, sections 4.4 and 5).

Every save (the Register and Parts tabs, the old substitute-group API, an undo) turns its request
into ``Change`` rows: a table, the key of a row and its values before and after (None: the row is
absent). The caller checks them as a whole; they are then written in an order the foreign keys
accept and recorded as one ``ebom_save`` with its ``ebom_change`` rows, so the save can be undone.

A row created in the save may be pointed to before the database gives it an id: it carries a
negative id until it is written (``part_group_id`` and ``req_type_id`` of the same save follow).
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime
from itertools import groupby
from typing import Any
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.auth.sessions import as_utc
from procurement_api.errors import AppError, ConflictError
from procurement_api.models import (
    EbomChange,
    EbomProcessItem,
    EbomReqCategory,
    EbomReqPartGroup,
    EbomReqTarget,
    EbomReqType,
    EbomRow,
    EbomSave,
    ItemModel,
    ItemPart,
    PartGroup,
    SubstituteGroup,
    SubstituteMember,
)

Values = dict[str, Any]


@dataclass(frozen=True)
class Spec:
    model: type[Any]
    key: tuple[str, ...]
    #: Columns kept in the history (old and new values).
    values: tuple[str, ...] = ()
    #: The table keeps who saved a row last.
    stamped: bool = False
    #: Other tables point to it: created first, deleted last.
    parent: bool = False


SPECS: dict[str, Spec] = {
    "part_group": Spec(PartGroup, ("id",), ("name", "category", "note"), stamped=True, parent=True),
    "item_part": Spec(ItemPart, ("item",), ("part_group_id",), stamped=True),
    "item_model": Spec(ItemModel, ("item", "model_code")),
    "substitute_group": Spec(SubstituteGroup, ("id",), ("name", "direction", "note", "created_by"),
                             stamped=True, parent=True),
    "substitute_member": Spec(SubstituteMember, ("item",), ("group_id", "is_primary", "sort_order")),
    "ebom_process_item": Spec(EbomProcessItem, ("process_code", "item"), ("note",), stamped=True),
    "ebom_row": Spec(EbomRow, ("process_code", "target_code", "item"), ("qty", "note"), stamped=True),
    "ebom_req_type": Spec(EbomReqType, ("id",), ("process_code", "name", "note"), stamped=True, parent=True),
    "ebom_req_category": Spec(EbomReqCategory, ("req_type_id", "catalog_group_id")),
    "ebom_req_part_group": Spec(EbomReqPartGroup, ("req_type_id", "part_group_id")),
    "ebom_req_target": Spec(EbomReqTarget, ("req_type_id", "target_code")),
}
#: Fields pointing to a parent row, by the table of that row.
_ID_REFS = {"part_group_id": "part_group", "req_type_id": "ebom_req_type"}


@dataclass(frozen=True)
class Change:
    entity: str
    key: Values
    old: Values | None
    new: Values | None
    process_code: str = ""
    target_code: str = ""
    item: str = ""

    def entity_key(self) -> str:
        return "|".join(str(v) for v in self.key.values())

    def inverse(self) -> Change:
        return replace(self, old=self.new, new=self.old)


@dataclass(frozen=True)
class SaveMeta:
    reason: str
    note: str
    #: Employee number (or login) of who saves.
    user: str
    dry_run: bool = False


@dataclass
class Effects:
    targets: int = 0
    lines: list[str] = field(default_factory=list)
    processes: list[str] = field(default_factory=list)


@dataclass
class SaveResult:
    #: None for a dry run or when nothing changed.
    save_id: str | None
    changes: int
    warnings: list[Values]
    effects: Effects


@dataclass
class Problems:
    """Problems found while checking a save: ``{key, field, code, message}`` like master data."""

    items: list[Values] = field(default_factory=list)

    def add(self, key: str, fld: str | None, code: str, message: str) -> None:
        self.items.append({"key": key, "field": fld, "code": code, "message": message})

    def raise_if_any(self, what: str) -> None:
        if self.items:
            raise AppError(f"{len(self.items)} problem(s) in the {what}; nothing was saved.",
                           code="EBOM_INVALID", status_code=422, extra={"errors": self.items})


def parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return as_utc(datetime.fromisoformat(value.replace("Z", "+00:00")))
    except ValueError:
        return None


def stale(obj: Any, seen: str | None) -> bool:
    """The row was saved by someone else since it was read at ``seen``."""
    when = parse_time(seen)
    return when is not None and as_utc(obj.updated_at) != when


def iso(value: datetime | None) -> str | None:
    return as_utc(value).isoformat() if value else None


def key_of(entity: str, entity_key: str) -> Values:
    """The key of a recorded change (``ebom_change.entity_key``) as columns."""
    spec = SPECS[entity]
    table = spec.model.__table__
    parts = entity_key.split("|", len(spec.key) - 1)
    return {c: int(v) if table.c[c].type.python_type is int else v for c, v in zip(spec.key, parts, strict=True)}


def _phase(ch: Change) -> tuple[int, int]:
    spec = SPECS[ch.entity]
    if ch.new is None:
        return (3, 0) if spec.parent else (0, 0)
    if spec.parent:
        return (1, 0)
    # A group's primary code is unset before another is set: one primary per group at any time.
    return (2, 1 if ch.new.get("is_primary") else 0)


def _resolve(ch: Change, ids: dict[tuple[str, int], int]) -> Change:
    def fix(values: Values | None) -> Values | None:
        if values is None:
            return None
        return {k: ids.get((_ID_REFS[k], v), v) if k in _ID_REFS and isinstance(v, int) and v < 0 else v
                for k, v in values.items()}
    return replace(ch, key=fix(ch.key) or {}, old=fix(ch.old), new=fix(ch.new))


async def find(db: AsyncSession, entity: str, key: Values) -> Any:
    spec = SPECS[entity]
    return (await db.scalars(select(spec.model).filter_by(**key))).first()


async def current(db: AsyncSession, ch: Change) -> Values | None:
    """The values of the change's row as stored now (None: absent)."""
    obj = await find(db, ch.entity, ch.key)
    return None if obj is None else {v: getattr(obj, v) for v in SPECS[ch.entity].values}


async def _apply_one(db: AsyncSession, ch: Change, user: str, ids: dict[tuple[str, int], int]) -> Change:
    spec = SPECS[ch.entity]
    stamp = {"updated_by": user} if spec.stamped else {}
    obj = await find(db, ch.entity, ch.key)
    if ch.new is None:
        if obj is not None:
            await db.delete(obj)
        return ch
    if obj is not None:
        for name, value in {**ch.new, **stamp}.items():
            setattr(obj, name, value)
        return ch
    temp = ch.key.get("id") if isinstance(ch.key.get("id"), int) and ch.key["id"] < 0 else None
    key = {k: v for k, v in ch.key.items() if not (k == "id" and temp is not None)}
    obj = spec.model(**key, **ch.new, **stamp)
    db.add(obj)
    if temp is None:
        return ch
    await db.flush()
    ids[(ch.entity, temp)] = obj.id
    return replace(ch, key={"id": obj.id})


def _groups_touched(changes: list[Change]) -> tuple[set[str], set[str]]:
    """Substitute groups whose codes or values change, and those created by the save."""
    touched: set[str] = set()
    created: set[str] = set()
    for ch in changes:
        if ch.entity == "substitute_group":
            touched.add(ch.key["id"])
            if ch.old is None:
                created.add(ch.key["id"])
        elif ch.entity == "substitute_member":
            touched.update(v["group_id"] for v in (ch.old, ch.new) if v)
    return touched, created


async def apply_changes(db: AsyncSession, changes: list[Change], user: str) -> list[Change]:
    """Write the changes; returns them as written (temporary ids replaced by the real ones)."""
    ids: dict[tuple[str, int], int] = {}
    out: list[Change] = []
    for _phase_key, batch in groupby(sorted(changes, key=_phase), key=_phase):
        for ch in batch:
            out.append(await _apply_one(db, _resolve(ch, ids), user, ids))
        await db.flush()
    touched, created = _groups_touched(out)
    for gid in sorted(touched - created):
        group = await db.get(SubstituteGroup, gid)
        if group is not None:
            group.version += 1
            group.updated_by = user
    await db.flush()
    return out


async def record(db: AsyncSession, changes: list[Change], meta: SaveMeta, undo_of: str | None = None) -> str:
    save = EbomSave(id=str(uuid4()), changed_by=meta.user, reason=meta.reason, note=meta.note[:1000],
                    undo_of=undo_of)
    db.add(save)
    await db.flush()
    db.add_all(EbomChange(save_id=save.id, process_code=ch.process_code, entity=ch.entity,
                          entity_key=ch.entity_key()[:200], target_code=ch.target_code, item=ch.item,
                          old_value=ch.old, new_value=ch.new) for ch in changes)
    return save.id


async def commit_changes(db: AsyncSession, changes: list[Change], meta: SaveMeta,
                         undo_of: str | None = None) -> str:
    """Write and record the changes in one transaction."""
    try:
        written = await apply_changes(db, changes, meta.user)
        save_id = await record(db, written, meta, undo_of)
        await db.commit()
    except IntegrityError as e:
        await db.rollback()
        raise ConflictError("The data changed while saving; reload and try again.", code="EBOM_CONFLICT") from e
    return save_id
