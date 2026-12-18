"""Saving master data in batches (docs/data-grid-plan.md, section 5).

A batch is what the Excel-like grid sends when "Save" is pressed: rows to add or change
(``upserts``) and keys to delete. It is checked as a whole against the data as it will be after
the batch, then written in one transaction: all or nothing. Every problem is reported with the
row key and the field, so the grid can mark the cell.

Checks: required values, duplicate keys, references (a line's processes, an EM No's process, line
and team must exist; the team is a TEAM node of ``models.org``), rows changed by someone else since
they were read (``updated_at``), and keys still in use when deleted.

An EM No's factory, shop, group line, floor and line are derived from its code (``em_no_code``);
its Budget Team, line-runs-process and scope rules are in ``em_no_rules``.

The organisation itself (plant to unit) is saved by ``org_save``. An EM No's Budget Team
(``budget_code``, ``budget_name``) other than its team's needs ``master.budget.edit``.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import em_no_code
from procurement_api import em_no_rules as em_rules
from procurement_api.auth.sessions import as_utc
from procurement_api.em_no_rules import BUDGET_FIELDS
from procurement_api.errors import AppError, ForbiddenError
from procurement_api.models import EmNo, Line, OrgProcess, Personnel, Process
from procurement_api.models.org import TEAM
from procurement_api.org_tree import OrgTree
from procurement_api.org_tree import load as load_org

Row = dict[str, Any]


@dataclass(frozen=True)
class Kind:
    """One kind of master data: its table, key column and how a row is cleaned up."""

    name: str
    model: type[Any]
    key: str
    label: str
    clean: Callable[[Row], Row]
    required: tuple[str, ...] = ()


def _text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _codes(value: Any) -> list[str]:
    """A list of codes, from a list or from "PA, PB" / "PA;PB"; upper case, no repeats."""
    items = value if isinstance(value, list) else str(value or "").replace(";", ",").split(",")
    out: list[str] = []
    for item in items:
        code = _text(item).upper()
        if code and code not in out:
            out.append(code)
    return out


def _names(value: Any) -> list[str]:
    """A list of names (line ids, models), from a list or from "A, B" / "A;B"; case kept, no repeats."""
    items = value if isinstance(value, list) else str(value or "").replace(";", ",").split(",")
    out: list[str] = []
    for item in items:
        line = _text(item)
        if line and line not in out:
            out.append(line)
    return out


def _clean_process(r: Row) -> Row:
    return {"code": _text(r.get("code")).upper(), "name": _text(r.get("name")),
            "sort_order": int(r.get("sort_order") or 0), "active": bool(r.get("active", True)),
            "note": _text(r.get("note"))}


def _clean_line(r: Row) -> Row:
    return {"id": _text(r.get("id")), "factory_id": _text(r.get("factory_id")).upper(),
            "floor": _text(r.get("floor")), "processes": _codes(r.get("processes")),
            "models": _names(r.get("models")),
            "active": bool(r.get("active", True)), "note": _text(r.get("note"))}


def _budget(r: Row) -> Row:
    """Budget Team fields sent with the row; a field left out (None) keeps the stored value."""
    return {f: _text(r[f]) for f in BUDGET_FIELDS if r.get(f) is not None}


_EM_TEXT = ("machine", "unit", "assembly", "element", "maker")


def _clean_em_no(r: Row) -> Row:
    """The derived fields come from the code: what the client sends for them is ignored."""
    em_no = _text(r.get("em_no")).upper()
    return {"em_no": em_no, **em_no_code.derived(em_no), **{k: _text(r.get(k)) for k in _EM_TEXT},
            "process": _text(r.get("process")).upper(), "team": _text(r.get("team")).upper(), **_budget(r)}


KINDS: dict[str, Kind] = {
    k.name: k
    for k in (
        Kind("processes", Process, "code", "process", _clean_process, ("code", "name")),
        Kind("lines", Line, "id", "line", _clean_line, ("id",)),
        Kind("em-nos", EmNo, "em_no", "EM No", _clean_em_no, ("em_no", "team")),
    )
}


@dataclass
class BatchResult:
    created: list[str] = field(default_factory=list)
    updated: list[str] = field(default_factory=list)
    deleted: list[str] = field(default_factory=list)


@dataclass
class _Errors:
    items: list[Row] = field(default_factory=list)

    def add(self, key: str, fld: str | None, code: str, message: str) -> None:
        self.items.append({"key": key, "field": fld, "code": code, "message": message})


def row_of(obj: Any) -> Row:
    """A stored row as the API returns it."""
    cols = obj.__table__.columns.keys()
    out: Row = {c: getattr(obj, c) for c in cols}
    for c in ("created_at", "updated_at"):
        out[c] = as_utc(out[c]).isoformat() if out[c] else None
    return out


async def list_rows(db: AsyncSession, kind: Kind) -> list[Row]:
    stmt = select(kind.model).order_by(*_order(kind))
    return [row_of(o) for o in (await db.scalars(stmt)).all()]


def _order(kind: Kind) -> list[Any]:
    m = kind.model
    if kind.name == "processes":
        return [m.sort_order, m.code]
    return [getattr(m, kind.key)]


async def _all(db: AsyncSession, model: type[Any]) -> list[Any]:
    return list((await db.scalars(select(model))).all())


async def _count(db: AsyncSession, column: Any, value: str) -> int:
    return int(await db.scalar(select(func.count()).where(column == value)) or 0)


def _parse_time(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        return as_utc(datetime.fromisoformat(str(value).replace("Z", "+00:00")))
    except ValueError:
        return None


@dataclass
class BatchChange:
    """Rows to save and keys to delete. ``budget_edit``: the user may change Budget Team
    (``master.budget.edit``). ``teams``: the teams whose EM Nos the user may change (None: any)."""

    upserts: Iterable[Row]
    deletes: Iterable[str] = ()
    budget_edit: bool = True
    teams: frozenset[str] | None = None


@dataclass
class _Batch:
    """One batch of one kind while it is checked."""

    kind: Kind
    rows: dict[str, Row] = field(default_factory=dict)
    seen_at: dict[str, Any] = field(default_factory=dict)
    to_delete: list[str] = field(default_factory=list)
    existing: dict[str, Any] = field(default_factory=dict)
    errors: _Errors = field(default_factory=_Errors)


async def apply_batch(
    db: AsyncSession, kind: Kind, change: BatchChange, user: str
) -> BatchResult:
    """Check every row first; save all of them, or none (MASTER_DATA_INVALID lists the problems)."""
    batch = _Batch(kind)
    _read_rows(batch, change.upserts)
    _check_values(batch)
    _read_deletes(batch, change.deletes)
    await _load_existing(db, batch)
    if kind.name == "em-nos":
        await _check_em_nos(db, batch, change)
    elif not change.budget_edit:
        _check_budget(batch)
    _check_stale(batch)
    await _check_references(db, kind, batch.rows, set(batch.to_delete), batch.errors)

    if batch.errors.items:
        raise AppError(
            f"{len(batch.errors.items)} problem(s) in the {kind.label} rows; nothing was saved.",
            code="MASTER_DATA_INVALID", status_code=422, extra={"errors": batch.errors.items},
        )
    return await _save(db, batch, user)


def _read_rows(batch: _Batch, upserts: Iterable[Row]) -> None:
    kind, errors = batch.kind, batch.errors
    for raw in upserts:
        row = kind.clean(raw)
        key = _text(row.get(kind.key))
        for fld in kind.required:
            if not row.get(fld):
                errors.add(key, fld, "REQUIRED", f"{fld} is required.")
        if not key:
            continue
        if key in batch.rows:
            errors.add(key, kind.key, "DUPLICATE", f"{kind.label} {key} is twice in the batch.")
        batch.rows[key] = row
        batch.seen_at[key] = raw.get("updated_at")


def _check_values(batch: _Batch) -> None:
    for key in batch.rows:
        if batch.kind.name == "em-nos":
            try:
                em_no_code.decode(key)
            except em_no_code.EmNoCodeError as e:
                batch.errors.add(key, "em_no", e.code, e.message)


def _read_deletes(batch: _Batch, deletes: Iterable[str]) -> None:
    batch.to_delete = [k for k in dict.fromkeys(_text(d) for d in deletes) if k]
    for key in batch.to_delete:
        if key in batch.rows:
            batch.errors.add(
                key, batch.kind.key, "DUPLICATE",
                f"{batch.kind.label} {key} is both saved and deleted.",
            )


async def _load_existing(db: AsyncSession, batch: _Batch) -> None:
    keys = list(batch.rows) + batch.to_delete
    if not keys:
        return
    kind = batch.kind
    col = getattr(kind.model, kind.key)
    stored = (await db.scalars(select(kind.model).where(col.in_(keys)))).all()
    batch.existing = {getattr(o, kind.key): o for o in stored}


def _check_budget(batch: _Batch) -> None:
    """Without ``master.budget.edit`` the Budget Team is kept: sending it back unchanged is fine."""
    _forbid_budget([key for key, row in batch.rows.items()
                    for f in BUDGET_FIELDS
                    if f in row and row[f] != getattr(batch.existing.get(key), f, "")])


def _forbid_budget(changed: list[str]) -> None:
    if changed:
        raise ForbiddenError(
            f"Only ADMIN changes the Budget Team ({', '.join(dict.fromkeys(changed))}).",
            code="BUDGET_EDIT_FORBIDDEN",
        )


def _check_stale(batch: _Batch) -> None:
    """A row changed by someone else since it was read, or a delete of a row that is gone."""
    label = batch.kind.label
    for key in batch.rows:
        obj, seen = batch.existing.get(key), _parse_time(batch.seen_at[key])
        if obj is not None and seen is not None and as_utc(obj.updated_at) != seen:
            batch.errors.add(key, None, "CONFLICT",
                             f"{label} {key} was changed by {getattr(obj, 'updated_by', '') or 'someone'} since it "
                             "was read. Reload it.")
    for key in batch.to_delete:
        if key not in batch.existing:
            batch.errors.add(key, None, "NOT_FOUND", f"{label} {key} does not exist.")


async def _save(db: AsyncSession, batch: _Batch, user: str) -> BatchResult:
    result = BatchResult()
    # Not every table keeps who saved a row last (EM Nos do not).
    by: Row = {"updated_by": user} if hasattr(batch.kind.model, "updated_by") else {}
    for key, row in batch.rows.items():
        obj = batch.existing.get(key)
        if obj is None:
            db.add(batch.kind.model(**row, **by))
            result.created.append(key)
        else:
            for name, value in {**row, **by}.items():
                setattr(obj, name, value)
            result.updated.append(key)
    for key in batch.to_delete:
        await db.delete(batch.existing[key])
        result.deleted.append(key)
    await db.commit()
    return result


def team_budgets(tree: OrgTree) -> dict[str, dict[str, str]]:
    """Budget Team of every team: the budget the node spends; no name (the web shows EMS's)."""
    return {c: {"budget_code": tree.budget_of(c), "budget_name": ""} for c in tree.of_level(TEAM)}


async def _check_em_nos(db: AsyncSession, batch: _Batch, change: BatchChange) -> None:
    """Budget Team from the team, the line runs the process, the user's teams (``em_no_rules``)."""
    teams = team_budgets(await load_org(db))
    em_rules.fill_budget(batch.rows, batch.existing, teams)
    if not change.budget_edit:
        _forbid_budget(em_rules.budget_changes(batch.rows, batch.existing, teams))
    lines = {line.id: list(line.processes or []) for line in await _all(db, Line)}
    em_rules.check_process_on_line(batch.rows, lines, batch.errors.add)
    if change.teams is not None:
        em_rules.check_scope(batch.rows, batch.existing, batch.to_delete, change.teams, batch.errors.add)


def _after(stored: list[Any], key: str, rows: dict[str, Row], deleted: set[str],
           mine: bool) -> dict[str, Row]:
    """Rows of a kind as they will be after the batch (``mine``: the batch is of this kind)."""
    out = {getattr(o, key): {c: getattr(o, c) for c in o.__table__.columns.keys()}
           for o in stored}
    if mine:
        for k in deleted:
            out.pop(k, None)
        out.update(rows)
    return out


# Every kind's table as (model, key column); references are checked against these.
_TABLES: dict[str, tuple[type[Any], str]] = {
    "processes": (Process, "code"),
    "lines": (Line, "id"),
}

# References a row makes: (field, table it points to, its name in the message, many values).
_REFERENCES: dict[str, tuple[tuple[str, str, str, bool], ...]] = {
    "lines": (("processes", "processes", "process", True),),
    "em-nos": (
        ("process", "processes", "process", False),
        ("line", "lines", "line", False),
        ("team", "teams", "team", False),
    ),
}

async def _check_references(db: AsyncSession, kind: Kind, rows: dict[str, Row],
                            deleted: set[str], errors: _Errors) -> None:
    tables = {
        name: _after(await _all(db, model), key, rows, deleted, kind.name == name)
        for name, (model, key) in _TABLES.items()
    }
    tree = await load_org(db)
    tables["teams"] = {c: {} for c in tree.of_level(TEAM)}
    _check_unknown(kind, rows, tables, errors)
    for key in deleted:
        used = await _used_by(db, kind.name, key, tables)
        if used:
            errors.add(key, None, "IN_USE",
                       f"{kind.label} {key} is used by {', '.join(used[:5])}"
                       f"{' and more' if len(used) > 5 else ''}. Make it inactive instead.")


def _check_unknown(kind: Kind, rows: dict[str, Row], tables: dict[str, dict[str, Row]],
                   errors: _Errors) -> None:
    for key, row in rows.items():
        for fld, table, what, many in _REFERENCES.get(kind.name, ()):
            values = row[fld] if many else [row[fld]]
            unknown = [v for v in values if v and v not in tables[table]]
            if unknown:
                errors.add(key, fld, "UNKNOWN_REFERENCE", f"Unknown {what}: {', '.join(unknown)}.")


async def _used_by(db: AsyncSession, kind_name: str, key: str,
                   tables: dict[str, dict[str, Row]]) -> list[str]:
    """What still points to a row about to be deleted."""
    lines = tables["lines"]
    used: list[str] = []
    if kind_name == "processes":
        used += [f"line {i}" for i, r in lines.items() if key in r["processes"]]
        used += await counted(db, (OrgProcess.process_code, key, "organisation nodes"))
        used += await counted(db, (EmNo.process, key, "EM No"))
        used += await _people_with_process(db, key)
    elif kind_name == "lines":
        used += await counted(db, (EmNo.line, key, "EM No"))
    return used


async def _people_with_process(db: AsyncSession, code: str) -> list[str]:
    people = await db.execute(select(Personnel.process, Personnel.processes))
    n = sum(1 for current, codes in people if current == code or code in (codes or []))
    return [f"{n} people"] if n else []


async def counted(db: AsyncSession, *checks: tuple[Any, str, str]) -> list[str]:
    """``"<n> <what>"`` for each (column, value, what) with rows."""
    out: list[str] = []
    for column, value, what in checks:
        if c := await _count(db, column, value):
            out.append(f"{c} {what}")
    return out
