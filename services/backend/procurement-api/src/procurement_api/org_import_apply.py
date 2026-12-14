"""Comparing a pasted organisation with the database, and storing it (``org_import`` reads it).

The paste replaces every Department, Team, Part and Unit and the processes of the units, in one
transaction. Kept from the stored rows: a team's id, name, lines, leader and location (People
name their team), the short names of parts and units, a Budget Team an ADMIN already set on a
team or part, ``active`` and notes. New process codes are created with the code as name.

Nothing is removed silently: an entry that disappears while people, requisitions, EM Nos, item
stock or common items still point to it blocks the import, and so does an Engineer whose processes would
no longer all belong to their part. The blocks are listed (``in_use``).
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.errors import AppError, ConflictError
from procurement_api.master_data import counted, recompute_processes
from procurement_api.models import (
    CommonItem,
    Department,
    EmNo,
    ItemTeamStock,
    Part,
    Personnel,
    Process,
    Requisition,
    Team,
    Unit,
)
from procurement_api.org_import import Entry, Plan

KINDS = ("departments", "teams", "parts", "units", "processes")


@dataclass
class KindChanges:
    added: list[str] = field(default_factory=list)
    changed: list[str] = field(default_factory=list)
    removed: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class InUse:
    kind: str
    key: str
    name: str
    used_by: list[str]


@dataclass
class Preview:
    plan: Plan
    changes: dict[str, KindChanges]
    in_use: list[InUse]
    #: Team id of each planned team (EMS code), an existing team's id when it is kept.
    team_ids: dict[str, str]
    stored: dict[str, dict[str, Any]]

    def counts(self) -> dict[str, int]:
        return {what: sum(len(getattr(c, what)) for c in self.changes.values())
                for what in ("added", "changed", "removed")}


async def _stored(db: AsyncSession) -> dict[str, dict[str, Any]]:
    async def by(model: type[Any], key: str) -> dict[str, Any]:
        return {getattr(o, key): o for o in await db.scalars(select(model))}

    return {"departments": await by(Department, "code"), "teams": await by(Team, "id"),
            "parts": await by(Part, "code"), "units": await by(Unit, "code"),
            "processes": await by(Process, "code")}


def _team_ids(plan: Plan, teams: dict[str, Team]) -> dict[str, str]:
    """A planned team keeps the id of the stored team with its id, code or name."""
    out: dict[str, str] = {}
    for code, entry in plan.teams.items():
        same = [t.id for t in teams.values()
                if (code in (t.id, t.code) or t.name == entry.name) and t.id not in out.values()]
        out[code] = same[0] if same else code
    return out


def _values(kind: str, entry: Entry, team_ids: dict[str, str], obj: Any | None) -> dict[str, Any]:
    """Columns to write for a planned entry (``obj``: the stored row, None for a new one)."""
    if kind == "departments":
        return {"code": entry.code, "name": entry.name}
    out: dict[str, Any] = {"ems_budget_code": entry.ems_budget_code}
    if obj is None:
        out["name"] = entry.name
    if kind == "units" or obj is None or not obj.budget_code:
        out.update(budget_code=entry.budget_code, budget_name=entry.budget_name)
    if kind == "teams":
        out.update(id=team_ids[entry.code], code=entry.code, dept_code=entry.parent,
                   department=entry.name, department_code=entry.code)
    elif kind == "parts":
        out.update(code=entry.code, team=team_ids[entry.parent], department=entry.name,
                   department_id=entry.department_id)
    else:
        out.update(code=entry.code, part=entry.parent, department=entry.name,
                   department_id=entry.department_id, processes=list(entry.processes))
    return out


def _planned(plan: Plan, kind: str, team_ids: dict[str, str]) -> dict[str, Entry]:
    """Planned entries of a kind by stored key (team id for teams)."""
    entries: dict[str, Entry] = getattr(plan, kind)
    if kind == "teams":
        return {team_ids[code]: e for code, e in entries.items()}
    return dict(entries)


def _differs(obj: Any, values: dict[str, Any]) -> bool:
    return any(getattr(obj, k) != v for k, v in values.items())


def _changes(plan: Plan, stored: dict[str, dict[str, Any]], team_ids: dict[str, str]) -> dict[str, KindChanges]:
    out: dict[str, KindChanges] = {}
    for kind in KINDS[:-1]:
        planned, rows, ch = _planned(plan, kind, team_ids), stored[kind], KindChanges()
        for key, entry in planned.items():
            obj = rows.get(key)
            if obj is None:
                ch.added.append(key)
            elif _differs(obj, _values(kind, entry, team_ids, obj)):
                ch.changed.append(key)
        ch.removed = [key for key in rows if key not in planned]
        out[kind] = ch
    out["processes"] = KindChanges(added=[p for p in plan.processes if p not in stored["processes"]])
    return out


async def _uses(db: AsyncSession, kind: str, obj: Any) -> list[str]:
    stock = (ItemTeamStock.department_code, getattr(obj, "code", ""), "item stock rows")
    if kind == "departments":
        return await counted(db, (CommonItem.dept_code, obj.code, "common items"))
    if kind == "teams":
        return await counted(db, (Personnel.team, obj.name, "people"), (Requisition.team, obj.id, "requisitions"),
                             (EmNo.team, obj.id, "EM No"), stock)
    if kind == "parts":
        return await counted(db, (Personnel.part, obj.code, "people"), stock)
    return await counted(db, stock)


async def _engineers_outside(db: AsyncSession, plan: Plan) -> list[InUse]:
    """Engineers whose processes would not all be processes of their part any more."""
    part_processes: dict[str, set[str]] = {code: set() for code in plan.parts}
    for unit in plan.units.values():
        part_processes.setdefault(unit.parent, set()).update(unit.processes)
    out: list[InUse] = []
    people = await db.scalars(select(Personnel).where(Personnel.role == "ENGINEER",
                                                      Personnel.part.in_(list(plan.parts))))
    for person in people:
        missing = [p for p in person.processes or [] if p not in part_processes[person.part]]
        if missing:
            out.append(InUse("parts", person.part, plan.parts[person.part].name,
                             [f"{person.employee_no} ({person.name}) works on {', '.join(missing)}"]))
    return out


async def preview(db: AsyncSession, plan: Plan) -> Preview:
    stored = await _stored(db)
    team_ids = _team_ids(plan, stored["teams"])
    changes = _changes(plan, stored, team_ids)
    in_use: list[InUse] = []
    for kind in KINDS[:-1]:
        for key in changes[kind].removed:
            obj = stored[kind][key]
            if used := await _uses(db, kind, obj):
                in_use.append(InUse(kind, key, obj.name, used))
    in_use += await _engineers_outside(db, plan)
    return Preview(plan, changes, in_use, team_ids, stored)


def _write_kind(db: AsyncSession, pv: Preview, kind: str, model: type[Any], user: str) -> None:
    for key, entry in _planned(pv.plan, kind, pv.team_ids).items():
        obj = pv.stored[kind].get(key)
        values = _values(kind, entry, pv.team_ids, obj)
        if obj is None:
            db.add(model(**values, updated_by=user))
        elif _differs(obj, values):
            for name, value in values.items():
                setattr(obj, name, value)
            obj.updated_by = user


async def apply(db: AsyncSession, pv: Preview, user: str) -> None:
    """Store the plan in one transaction; refuses on any row error or entry still in use."""
    errors = [asdict(r) for r in pv.plan.rows if r.errors]
    if errors:
        raise AppError(f"{len(errors)} row(s) have errors; nothing was saved.", code="ORG_IMPORT_INVALID",
                       status_code=422, extra={"rows": errors})
    if pv.in_use:
        raise ConflictError(f"{len(pv.in_use)} entries are still in use; nothing was saved.",
                            code="ORG_IMPORT_IN_USE", extra={"in_use": [asdict(u) for u in pv.in_use]})
    for kind in ("units", "parts", "teams", "departments"):
        for key in pv.changes[kind].removed:
            await db.delete(pv.stored[kind][key])
    await db.flush()
    models: dict[str, type[Any]] = {"departments": Department, "teams": Team, "parts": Part, "units": Unit}
    for kind, model in models.items():
        _write_kind(db, pv, kind, model, user)
        await db.flush()
    for code in pv.changes["processes"].added:
        db.add(Process(code=code, name=code, updated_by=user))
    await db.flush()
    await recompute_processes(db)
    await db.commit()
