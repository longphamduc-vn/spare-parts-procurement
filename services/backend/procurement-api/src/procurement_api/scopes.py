"""Which rows a user reaches through a permission (docs/plans/permissions-plan.md, step 7).

The permission table (``auth/permissions.py``) gives each role a scope; the user's position
(``positions.py``, carried on the ``Actor``) says where that scope is:

* ``ALL``: every team;
* ``DEPT``: the teams of the user's department; departments do not see each other;
* ``TEAM`` / ``PROCESS`` / ``OWN``: the user's team (``PROCESS`` and ``OWN`` add their own checks);
* ``PART``: the user's team, the requisitions of the people of their part (``wide``: the team).

A user not placed in a team reaches no team. Off when ``Settings.enforce_scopes`` is false.
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.auth import permissions as perms
from procurement_api.common_items import is_common
from procurement_api.errors import ForbiddenError
from procurement_api.models import Personnel, Team
from procurement_api.requisitions import Actor


@dataclass(frozen=True)
class Reach:
    #: Team ids reached; None = every team.
    teams: frozenset[str] | None = None
    #: Employee numbers of the requestors reached (Lead of a part); None = anyone of the teams.
    requestors: frozenset[str] | None = None

    def allows(self, team: str, requestor: str = "") -> bool:
        if self.teams is not None and team not in self.teams:
            return False
        return self.requestors is None or requestor.upper() in self.requestors


EVERYTHING = Reach()
NOTHING = Reach(teams=frozenset())


async def dept_teams(db: AsyncSession, dept_code: str) -> frozenset[str]:
    if not dept_code:
        return frozenset()
    return frozenset(await db.scalars(select(Team.id).where(Team.dept_code == dept_code)))


async def reach(db: AsyncSession, actor: Actor, permission: str, *, wide: bool = False) -> Reach:
    """The rows ``actor`` reaches through ``permission``."""
    scope = actor.scope(permission)
    if scope is None:
        return NOTHING
    if not actor.scoped or scope == perms.ALL:
        return EVERYTHING
    if scope == perms.DEPT:
        return Reach(teams=await dept_teams(db, actor.dept_code))
    if not actor.team_id:
        return NOTHING
    team = frozenset({actor.team_id})
    if scope == perms.PART and actor.part and not wide:
        team_name = await db.scalar(select(Team.name).where(Team.id == actor.team_id))
        people = await db.scalars(select(Personnel.employee_no)
                                  .where(Personnel.team == team_name, Personnel.part == actor.part))
        return Reach(teams=team, requestors=frozenset(e.upper() for e in people))
    return Reach(teams=team)


def out_of_scope(detail: str, code: str) -> ForbiddenError:
    return ForbiddenError(detail, code=code)


async def check_team(db: AsyncSession, actor: Actor, permission: str, team: str, code: str) -> None:
    """``team`` must be reached through ``permission`` (writes)."""
    if not (await reach(db, actor, permission, wide=True)).allows(team):
        raise out_of_scope(f"Team '{team or '-'}' is outside what you may change.", code)


async def check_process(db: AsyncSession, actor: Actor, permission: str, process: str, item_code: str,
                        code: str) -> None:
    """``PROCESS`` scope: the user's current process, or an item common in their department."""
    if not actor.scoped or actor.scope(permission) != perms.PROCESS:
        return
    if actor.process and process.strip().upper() == actor.process.upper():
        return
    if await is_common(db, actor.dept_code, item_code):
        return
    raise out_of_scope(
        f"You work on process '{actor.process or '-'}': '{process or 'any process'}' is allowed only for "
        "items marked common in your department.", code)
