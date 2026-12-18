"""Items common to the processes of a department (docs/plans/permissions-plan.md, step 6).

Engineers work on their current process (scope ``PROCESS``) plus the items marked common in
their department. The department's LEC marks them (``item.common.mark``, scope ``DEPT``);
super admins may mark for any department.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.auth import permissions as perms
from procurement_api.errors import AppError, ForbiddenError
from procurement_api.models import CommonItem, Item, Org
from procurement_api.models.org import DEPARTMENT
from procurement_api.positions import Position
from procurement_api.requisitions import Actor


async def list_common(db: AsyncSession, dept_code: str | None) -> list[CommonItem]:
    """Common items of one department, or of every department (``None``)."""
    query = select(CommonItem).order_by(CommonItem.dept_code, CommonItem.item_code)
    if dept_code is not None:
        query = query.where(CommonItem.dept_code == dept_code)
    return list(await db.scalars(query))


async def common_codes(db: AsyncSession, dept_code: str) -> set[str]:
    if not dept_code:
        return set()
    return {row.item_code for row in await list_common(db, dept_code)}


async def is_common(db: AsyncSession, dept_code: str, item_code: str) -> bool:
    code = item_code.strip().upper()
    return bool(dept_code and code) and await db.get(CommonItem, (dept_code, code)) is not None


async def _target_dept(db: AsyncSession, actor: Actor, where: Position, dept_code: str) -> str:
    scope = perms.scope_of(actor.role, "item.common.mark", super_admin=actor.super_admin)
    if scope is None:
        raise ForbiddenError(f"Your role ({actor.role}) does not mark common items.", code="COMMON_FORBIDDEN")
    wanted = dept_code.strip().upper() or where.dept_code
    if scope != perms.ALL and wanted != where.dept_code:
        raise ForbiddenError("An LEC marks the common items of their own department.", code="COMMON_FORBIDDEN")
    if not wanted:
        raise AppError("Place yourself in a team of a department first.", code="COMMON_NO_DEPARTMENT",
                       status_code=422)
    node = await db.get(Org, wanted)
    if node is None or node.level != DEPARTMENT:
        raise AppError(f"Unknown department '{wanted}'.", code="COMMON_INVALID", status_code=422)
    return wanted


async def mark(db: AsyncSession, actor: Actor, where: Position, item_code: str, *,
               common: bool, dept_code: str = "") -> CommonItem | None:
    """Mark (or unmark) ``item_code`` common in the actor's department."""
    dept = await _target_dept(db, actor, where, dept_code)
    code = item_code.strip().upper()
    row = await db.get(CommonItem, (dept, code))
    if not common:
        if row is not None:
            await db.delete(row)
            await db.commit()
        return None
    if row is None:
        if await db.get(Item, code) is None:
            raise AppError(f"Unknown item '{code}'.", code="COMMON_INVALID", status_code=422)
        row = CommonItem(dept_code=dept, item_code=code, marked_by=actor.sso_id)
        db.add(row)
        await db.commit()
    return row
