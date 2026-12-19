"""Reading and writing what hangs off a person (design v7): their place in the tree, their
processes (``person_process``) and their purchase-side tasks (``person_duty``).

A person sits on one node (``org_code``: a team, part or unit); their team and part follow from
the tree. Of their processes at most one is the default, the one they work on now.
"""

from __future__ import annotations

from collections.abc import Iterable

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.models import PersonDuty, PersonProcess
from procurement_api.org_tree import OrgTree


def place_of(tree: OrgTree, org_code: str | None) -> tuple[str, str]:
    """(team, part) of a person on ``org_code``; "" where there is none."""
    if not org_code:
        return "", ""
    return tree.team_of(org_code), tree.part_of(org_code)


def org_for(team: str, part: str) -> str | None:
    """The node a person sits on, from a team and a part ("" = the whole team)."""
    return part or team or None


def _ordered(links: Iterable[PersonProcess]) -> tuple[list[str], str]:
    rows = sorted(links, key=lambda x: (not x.is_default, x.process_code))
    return [x.process_code for x in rows], next((x.process_code for x in rows if x.is_default), "")


async def processes_of(db: AsyncSession, employee_no: str) -> tuple[list[str], str]:
    """(the processes, the default one or ""), the default first."""
    return _ordered(await db.scalars(select(PersonProcess).where(PersonProcess.employee_no == employee_no)))


async def all_processes(db: AsyncSession) -> dict[str, tuple[list[str], str]]:
    by: dict[str, list[PersonProcess]] = {}
    for link in await db.scalars(select(PersonProcess)):
        by.setdefault(link.employee_no, []).append(link)
    return {k: _ordered(v) for k, v in by.items()}


async def set_processes(db: AsyncSession, employee_no: str, codes: list[str], default: str) -> None:
    """Replace the person's processes; ``default`` is "" or one of ``codes``. Not committed."""
    await db.execute(delete(PersonProcess).where(PersonProcess.employee_no == employee_no))
    await db.flush()
    for code in dict.fromkeys(codes):
        db.add(PersonProcess(employee_no=employee_no, process_code=code, is_default=code == default))


async def all_duties(db: AsyncSession) -> dict[str, list[str]]:
    by: dict[str, list[str]] = {}
    for link in await db.scalars(select(PersonDuty).order_by(PersonDuty.duty_code)):
        by.setdefault(link.employee_no, []).append(link.duty_code)
    return by


async def set_duties(db: AsyncSession, employee_no: str, codes: list[str]) -> None:
    """Replace the person's purchase-side tasks. Not committed."""
    await db.execute(delete(PersonDuty).where(PersonDuty.employee_no == employee_no))
    await db.flush()
    for code in dict.fromkeys(codes):
        db.add(PersonDuty(employee_no=employee_no, duty_code=code))
