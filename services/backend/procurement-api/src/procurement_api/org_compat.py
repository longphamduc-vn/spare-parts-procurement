"""The organisation tree in the shape of the old department, team, part and unit lists.

Screens not moved to ``/api/v1/org`` yet read ``GET /api/v1/master/{departments,teams,parts,units}``;
these rows are built from the tree, read only. A node has no name: ``name`` is its code. A team's
lines are the lines of its machines (``equipment``). Goes away once every screen reads the tree.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import org_save
from procurement_api.models import Equipment
from procurement_api.models.org import DEPARTMENT, PART, TEAM, UNIT

Row = dict[str, Any]
KINDS = ("departments", "teams", "parts", "units")
_LEVEL = {"departments": DEPARTMENT, "teams": TEAM, "parts": PART, "units": UNIT}


def _common(n: Row) -> Row:
    return {"code": n["code"], "name": n["ems_name"] or n["code"], "active": n["is_active"], "note": n["note"],
            "updated_by": n["updated_by"], "created_at": n["created_at"], "updated_at": n["updated_at"]}


def _budget(n: Row) -> Row:
    return {"budget_code": n["effective_budget_code"], "budget_name": "", "ems_budget_code": ""}


def _shape(kind: str, n: Row, lines: dict[str, list[str]]) -> Row:
    base = _common(n)
    if kind == "departments":
        return {**base, "kind": "TECH"}
    ems = {"department": "", "department_id": n["ems_code"] or "", "lead_employee_id": ""}
    if kind == "teams":
        return {**base, **_budget(n), "id": n["code"], "lead_name": "", "lead_employee_id": "",
                "processes": n["processes"], "lines": lines.get(n["code"], []), "location": "",
                "department": "", "department_code": n["code"], "dept_code": n["dept_code"]}
    if kind == "parts":
        return {**base, **_budget(n), **ems, "team": n["parent_code"] or "", "processes": n["processes"]}
    return {**base, **_budget(n), **ems, "part": n["parent_code"] or "", "processes": n["processes"]}


async def _team_lines(db: AsyncSession) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    stmt = select(Equipment.team_code, Equipment.line_id).distinct().order_by(Equipment.line_id)
    for team, line in (await db.execute(stmt)).all():
        if team and line:
            out.setdefault(team, []).append(line)
    return out


async def rows(db: AsyncSession, kind: str) -> list[Row]:
    level = _LEVEL[kind]
    lines = await _team_lines(db) if kind == "teams" else {}
    return [_shape(kind, n, lines) for n in await org_save.list_nodes(db) if n["level"] == level]
