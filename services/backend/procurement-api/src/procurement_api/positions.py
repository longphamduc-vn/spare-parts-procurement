"""Where a user works: department > team > part > process (docs/plans/permissions-plan.md).

Kept on the user's row of People (``Personnel``, matched by employee number): ``team`` (code of a
TEAM node of the organisation tree), ``part`` (code of a PART node; "" = the whole team) and
``process``, the process they work on now: "" or one of their ``processes``. The department is the
DEPARTMENT node above the team (``OrgTree.dept_of``). Scopes of permissions are read from here.

Who sets a position (``users.position.edit``):

* ADMIN (and super admins): anyone's;
* LEC: people of their own department (or not placed yet), inside that department;
* Engineer: only their own current process (``OWN``), one of their processes.

Placing someone on a process that is not in their list (ADMIN, LEC) adds it to the list; an
Engineer's list must stay inside their part's processes (``personnel.check_processes``).
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.auth import permissions as perms
from procurement_api.errors import AppError, ForbiddenError, NotFoundError
from procurement_api.models import AppUser, Personnel, Process
from procurement_api.models.org import PART, TEAM
from procurement_api.org_tree import OrgTree
from procurement_api.org_tree import load as load_org
from procurement_api.personnel import check_processes
from procurement_api.requisitions import Actor


@dataclass(frozen=True)
class Position:
    dept_code: str = ""
    team: str = ""
    team_id: str = ""
    part: str = ""
    process: str = ""

    def as_dict(self) -> dict[str, str]:
        return {"dept_code": self.dept_code, "team": self.team, "team_id": self.team_id,
                "part": self.part, "process": self.process}


def _is(tree: OrgTree, code: str, level: str) -> bool:
    node = tree.nodes.get(code)
    return node is not None and node.level == level


def _position(tree: OrgTree, row: Personnel) -> Position:
    team = row.team if _is(tree, row.team, TEAM) else ""
    return Position(dept_code=tree.dept_of(team) if team else "", team=row.team, team_id=team,
                    part=row.part, process=row.process)


async def position_of(db: AsyncSession, employee_no: str) -> Position:
    """The user's position; empty when they are not in People."""
    row = await db.get(Personnel, employee_no.strip().upper()) if employee_no else None
    if row is None:
        return Position()
    return _position(await load_org(db), row)


async def positions(db: AsyncSession) -> dict[str, Position]:
    """Every person's position, by employee number."""
    tree = await load_org(db)
    return {row.employee_no: _position(tree, row) for row in await db.scalars(select(Personnel))}


def _invalid(detail: str) -> AppError:
    return AppError(detail, code="POSITION_INVALID", status_code=422)


def _check_own_change(actor: Actor, key: str, current: Position, team: str | None, part: str | None) -> None:
    """An engineer may change only their own process."""
    if key != actor.employee_id.strip().upper():
        raise ForbiddenError("Engineers change only their own position.", code="POSITION_FORBIDDEN")
    if team is not None and team != current.team or part is not None and part != current.part:
        raise ForbiddenError("Engineers change only their process; LEC moves people between teams.",
                             code="POSITION_FORBIDDEN")


async def _checked_dept(db: AsyncSession, team: str, part: str, process: str) -> str:
    """The department of a new position, after checking that its team, part and process exist."""
    tree = await load_org(db)
    if team and not _is(tree, team, TEAM):
        raise _invalid(f"Unknown team '{team}'.")
    if part and not (_is(tree, part, PART) and (not team or tree.team_of(part) == team)):
        raise _invalid(f"Part '{part}' is not a part of team '{team}'.")
    if process and await db.get(Process, process) is None:
        raise _invalid(f"Unknown process '{process}'.")
    return tree.dept_of(team) if team else ""


async def set_position(
    db: AsyncSession, actor: Actor, actor_position: Position, sso_id: str,
    *, team: str | None, part: str | None, process: str | None,
) -> Position:
    """Change what is given (None keeps it). Creates the user's People row when missing."""
    scope = perms.scope_of(actor.role, "users.position.edit", super_admin=actor.super_admin)
    if scope is None:
        raise ForbiddenError(f"Your role ({actor.role}) does not place people.", code="POSITION_FORBIDDEN")
    user = await db.get(AppUser, sso_id.strip().lower())
    if user is None or not user.employee_number:
        raise NotFoundError(f"{sso_id} has not signed in yet: no employee number to place.",
                            code="USER_NOT_FOUND")
    key = user.employee_number.strip().upper()
    row = await db.get(Personnel, key)
    current = await position_of(db, key)

    if scope == perms.OWN:
        _check_own_change(actor, key, current, team, part)

    new_team = current.team if team is None else team.strip().upper()
    new_part = current.part if part is None else part.strip().upper()
    new_process = current.process if process is None else process.strip().upper()
    new_dept = await _checked_dept(db, new_team, new_part, new_process)

    if scope == perms.DEPT:
        mine = actor_position.dept_code
        if not mine or current.dept_code not in ("", mine) or new_dept not in ("", mine):
            raise ForbiddenError("LEC places only people of their own department.", code="POSITION_FORBIDDEN")

    processes = list(row.processes or []) if row else []
    if new_process and new_process not in processes:
        if scope == perms.OWN:
            raise _invalid(f"Process '{new_process}' is not one of your processes.")
        processes.append(new_process)
    await check_processes(db, row.role if row else "ENGINEER", new_part, processes)

    if row is None:
        row = Personnel(employee_no=key, sso_id=user.sso_id, name=user.employee_name or user.sso_id,
                        department=user.department_name, role="ENGINEER", source="MANUAL")
        db.add(row)
    row.team, row.part, row.process, row.processes = new_team, new_part, new_process, processes
    await db.commit()
    return await position_of(db, key)
