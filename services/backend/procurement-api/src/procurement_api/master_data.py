"""Saving master data in batches (docs/data-grid-plan.md, section 5).

A batch is what the Excel-like grid sends when "Save" is pressed: rows to add or change
(``upserts``) and keys to delete. It is checked as a whole against the data as it will be after
the batch, then written in one transaction: all or nothing. Every problem is reported with the
row key and the field, so the grid can mark the cell.

Checks: required values, duplicate keys, references (a line's or a unit's processes, a team's
lines, an EM No's process, line and team must exist), unique team code and name, rows changed by
someone else since they were read (``updated_at``), and keys still in use when deleted.

An EM No's factory, shop, group line, floor and line are derived from its code (``em_no_code``);
its Budget Team, line-runs-process and scope rules are in ``em_no_rules``.

The processes of a part and of a team are derived (``recompute_processes``): the union of their
units' processes, recomputed on every save of the organisation. A part with no unit keeps the
processes it is given (some departments have parts only); a team's are always derived. Budget Team (``budget_code``, ``budget_name``) changes need ``master.budget.edit``.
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
from procurement_api.errors import AppError, ForbiddenError, NotFoundError
from procurement_api.models import Department, EmNo, Line, Part, Personnel, Process, Team, Unit
from procurement_api.models.master_data import DEPARTMENT_KINDS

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


def _clean_department(r: Row) -> Row:
    return {"code": _text(r.get("code")).upper(), "name": _text(r.get("name")),
            "kind": _text(r.get("kind")).upper() or "TECH", "active": bool(r.get("active", True)),
            "note": _text(r.get("note"))}


def _clean_line(r: Row) -> Row:
    return {"id": _text(r.get("id")), "factory_id": _text(r.get("factory_id")).upper(),
            "floor": _text(r.get("floor")), "processes": _codes(r.get("processes")),
            "models": _names(r.get("models")),
            "active": bool(r.get("active", True)), "note": _text(r.get("note"))}


def _budget(r: Row) -> Row:
    """Budget Team fields sent with the row; a field left out (None) keeps the stored value."""
    return {f: _text(r[f]) for f in BUDGET_FIELDS if r.get(f) is not None}


def _clean_part(r: Row) -> Row:
    return {"code": _text(r.get("code")).upper(), "name": _text(r.get("name")),
            "department": _text(r.get("department")),
            "department_id": _text(r.get("department_id")),
            "team": _text(r.get("team")).upper(),
            "processes": _codes(r.get("processes")),
            "lead_employee_id": _text(r.get("lead_employee_id")).upper(),
            "active": bool(r.get("active", True)), "note": _text(r.get("note")), **_budget(r)}


def _clean_unit(r: Row) -> Row:
    return {"code": _text(r.get("code")).upper(), "name": _text(r.get("name")),
            "department": _text(r.get("department")),
            "department_id": _text(r.get("department_id")),
            "part": _text(r.get("part")).upper(),
            "processes": _codes(r.get("processes")),
            "lead_employee_id": _text(r.get("lead_employee_id")).upper(),
            "active": bool(r.get("active", True)), "note": _text(r.get("note")), **_budget(r)}


def _clean_team(r: Row) -> Row:
    code = _text(r.get("code")).upper()
    return {"id": _text(r.get("id")) or code, "code": code, "name": _text(r.get("name")),
            "lead_name": _text(r.get("lead_name")),
            "lead_employee_id": _text(r.get("lead_employee_id")).upper(),
            "lines": _names(r.get("lines")),
            "location": _text(r.get("location")), "active": bool(r.get("active", True)),
            "department": _text(r.get("department")),
            "department_code": _text(r.get("department_code")),
            "dept_code": _text(r.get("dept_code")).upper(), **_budget(r)}


_EM_TEXT = ("machine", "unit", "assembly", "element", "maker")


def _clean_em_no(r: Row) -> Row:
    """The derived fields come from the code: what the client sends for them is ignored."""
    em_no = _text(r.get("em_no")).upper()
    return {"em_no": em_no, **em_no_code.derived(em_no), **{k: _text(r.get(k)) for k in _EM_TEXT},
            "process": _text(r.get("process")).upper(), "team": _text(r.get("team")).upper(), **_budget(r)}


KINDS: dict[str, Kind] = {
    k.name: k
    for k in (
        Kind("departments", Department, "code", "department", _clean_department, ("code", "name")),
        Kind("processes", Process, "code", "process", _clean_process, ("code", "name")),
        Kind("parts", Part, "code", "part", _clean_part, ("code", "name")),
        Kind("units", Unit, "code", "unit", _clean_unit, ("code", "name", "part")),
        Kind("lines", Line, "id", "line", _clean_line, ("id",)),
        Kind("teams", Team, "id", "team", _clean_team, ("code", "name")),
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
    """Rows to save and keys to delete. ``dept``: the LEC's department: teams and parts of other
    departments are refused, and a team saved without a department goes to theirs (None: any).
    ``budget_edit``: the user may change Budget Team (``master.budget.edit``). ``teams``: the teams
    whose EM Nos the user may change (None: any)."""

    upserts: Iterable[Row]
    deletes: Iterable[str] = ()
    dept: str | None = None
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
    if change.dept is not None:
        await _check_department(db, batch, change.dept)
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


# Fields limited to a fixed list of values, per kind.
_CHOICES: dict[str, tuple[tuple[str, tuple[str, ...]], ...]] = {
    "departments": (("kind", DEPARTMENT_KINDS),),
}


def _check_values(batch: _Batch) -> None:
    choices = _CHOICES.get(batch.kind.name, ())
    for key, row in batch.rows.items():
        for fld, allowed in choices:
            if row[fld] not in allowed:
                batch.errors.add(key, fld, "INVALID", f"{fld}: one of {', '.join(allowed)}.")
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
    if batch.kind.name in ORG_KINDS:
        await db.flush()
        await recompute_processes(db)
    await db.commit()
    return result


ORG_KINDS = ("teams", "parts", "units")


def _union(lists: Iterable[list[str]]) -> list[str]:
    return list(dict.fromkeys(code for codes in lists for code in codes))


async def recompute_processes(db: AsyncSession) -> None:
    """Part processes = union of its units' (a part with no unit keeps its own); team processes =
    union of its parts'. No commit."""
    units = sorted(await _all(db, Unit), key=lambda u: u.code)
    parts = sorted(await _all(db, Part), key=lambda p: p.code)
    for part in parts:
        own = [u for u in units if u.part == part.code]
        if not own:
            continue
        derived = _union(u.processes or [] for u in own)
        if part.processes != derived:
            part.processes = derived
    for team in await _all(db, Team):
        derived = _union(p.processes for p in parts if p.team == team.id)
        if team.processes != derived:
            team.processes = derived


BUDGET_KINDS = ORG_KINDS


async def set_budget(db: AsyncSession, kind: Kind, key: str, values: Row, user: str) -> Row:
    """Change the Budget Team of one team, part or unit (``master.budget.edit``)."""
    if kind.name not in BUDGET_KINDS:
        raise NotFoundError(f"{kind.label} has no Budget Team.")
    obj = await db.get(kind.model, key.strip())
    if obj is None:
        raise NotFoundError(f"{kind.label} {key} does not exist.")
    for name, value in _budget(values).items():
        setattr(obj, name, value)
    obj.updated_by = user
    await db.commit()
    return row_of(obj)


async def _check_em_nos(db: AsyncSession, batch: _Batch, change: BatchChange) -> None:
    """Budget Team from the team, the line runs the process, the user's teams (``em_no_rules``)."""
    teams = {t.id: t for t in await _all(db, Team)}
    em_rules.fill_budget(batch.rows, batch.existing, teams)
    if not change.budget_edit:
        _forbid_budget(em_rules.budget_changes(batch.rows, batch.existing, teams))
    lines = {line.id: list(line.processes or []) for line in await _all(db, Line)}
    em_rules.check_process_on_line(batch.rows, lines, batch.errors.add)
    if change.teams is not None:
        em_rules.check_scope(batch.rows, batch.existing, batch.to_delete, change.teams, batch.errors.add)


async def _check_department(db: AsyncSession, batch: _Batch, dept: str) -> None:
    """An LEC edits only the teams of their department and the parts of those teams."""
    touched = [(key, batch.existing.get(key)) for key in list(batch.rows) + batch.to_delete]
    if batch.kind.name == "teams":
        _check_team_scope(batch, dept, touched)
    elif batch.kind.name == "parts":
        mine: set[str] = set()
        if dept:
            mine = set(await db.scalars(select(Team.id).where(Team.dept_code == dept)))
        _check_part_scope(batch, mine, touched)


def _check_team_scope(batch: _Batch, dept: str, touched: list[tuple[str, Any]]) -> None:
    for key, row in batch.rows.items():
        row["dept_code"] = row["dept_code"] or dept
        if row["dept_code"] != dept:
            batch.errors.add(key, "dept_code", "OUT_OF_SCOPE",
                             f"Teams go only to your department ({dept or '-'}).")
    for key, obj in touched:
        if obj is not None and obj.dept_code != dept:
            batch.errors.add(key, None, "OUT_OF_SCOPE",
                             f"Team {key} belongs to another department.")


def _check_part_scope(batch: _Batch, mine: set[str], touched: list[tuple[str, Any]]) -> None:
    for key, row in batch.rows.items():
        if row.get("team") not in mine:
            batch.errors.add(key, "team", "OUT_OF_SCOPE",
                             "Parts go only to teams of your department.")
    for key, obj in touched:
        if obj is not None and obj.team and obj.team not in mine:
            batch.errors.add(key, None, "OUT_OF_SCOPE",
                             f"Part {key} belongs to a team of another department.")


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
    "departments": (Department, "code"),
    "processes": (Process, "code"),
    "lines": (Line, "id"),
    "teams": (Team, "id"),
    "parts": (Part, "code"),
    "units": (Unit, "code"),
}

# References a row makes: (field, table it points to, its name in the message, many values).
_REFERENCES: dict[str, tuple[tuple[str, str, str, bool], ...]] = {
    "lines": (("processes", "processes", "process", True),),
    "parts": (("team", "teams", "team", False), ("processes", "processes", "process", True)),
    "units": (("part", "parts", "part", False), ("processes", "processes", "process", True)),
    "teams": (
        ("dept_code", "departments", "department", False),
        ("lines", "lines", "line", True),
    ),
    "em-nos": (
        ("process", "processes", "process", False),
        ("line", "lines", "line", False),
        ("team", "teams", "team", False),
    ),
}

# Fields that must be unique (ignoring case) within a kind, and the kind's name in the message.
_UNIQUE: dict[str, tuple[tuple[str, ...], str]] = {
    "departments": (("name",), "Department"),
    "teams": (("code", "name"), "Team"),
    "parts": (("name",), "Part"),
    "units": (("name",), "Unit"),
}


async def _check_references(db: AsyncSession, kind: Kind, rows: dict[str, Row],
                            deleted: set[str], errors: _Errors) -> None:
    tables = {
        name: _after(await _all(db, model), key, rows, deleted, kind.name == name)
        for name, (model, key) in _TABLES.items()
    }
    _check_unknown(kind, rows, tables, errors)
    _check_unique(kind, rows, tables, errors)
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


def _check_unique(kind: Kind, rows: dict[str, Row], tables: dict[str, dict[str, Row]],
                  errors: _Errors) -> None:
    if kind.name not in _UNIQUE:
        return
    fields, label = _UNIQUE[kind.name]
    table = tables[kind.name]
    for fld in fields:
        owner: dict[str, str] = {}
        for tid, item in table.items():
            value = str(item[fld]).lower()
            if value in owner and (tid in rows or owner[value] in rows):
                errors.add(tid if tid in rows else owner[value], fld, "DUPLICATE",
                           f"{label} {fld} {item[fld]} is already used by {owner[value]}.")
            owner.setdefault(value, tid)


async def _used_by(db: AsyncSession, kind_name: str, key: str,
                   tables: dict[str, dict[str, Row]]) -> list[str]:
    """What still points to a row about to be deleted."""
    teams, lines, parts, units = tables["teams"], tables["lines"], tables["parts"], tables["units"]
    used: list[str] = []
    if kind_name == "departments":
        used += [f"team {r['name']}" for r in teams.values() if r["dept_code"] == key]
    elif kind_name == "processes":
        used += [f"line {i}" for i, r in lines.items() if key in r["processes"]]
        used += [f"unit {r['name']}" for r in units.values() if key in (r.get("processes") or [])]
        used += [f"part {r['name']}" for r in parts.values() if key in (r.get("processes") or [])]
        used += await counted(db, (EmNo.process, key, "EM No"))
        used += await _people_with_process(db, key)
    elif kind_name == "lines":
        used += [f"team {r['name']}" for r in teams.values() if key in r["lines"]]
        used += await counted(db, (EmNo.line, key, "EM No"))
    elif kind_name == "parts":
        used += [f"unit {r['name']}" for r in units.values() if r["part"] == key]
    elif kind_name == "teams":
        used += [f"part {r['name']}" for r in parts.values() if r["team"] == key]
        stored = await db.get(Team, key)
        used += await counted(db, (EmNo.team, key, "EM No"))
        if stored:
            used += await counted(db, (Personnel.team, stored.name, "people"))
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
