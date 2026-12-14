"""Items common to the processes of a department (``procurement_api.common_items``)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import common_items as svc
from procurement_api import positions as pos
from procurement_api.api.auth import CurrentUser
from procurement_api.api.routes.requisitions import current_actor
from procurement_api.db import get_session
from procurement_api.models import CommonItem

router = APIRouter(prefix="/api/v1/common-items", tags=["Common items"])
Db = Annotated[AsyncSession, Depends(get_session)]
ItemCode = Annotated[str, Path(min_length=1, max_length=50)]
ERRORS: dict[int | str, dict[str, str]] = {
    403: {"description": "COMMON_FORBIDDEN"},
    422: {"description": "COMMON_INVALID, COMMON_NO_DEPARTMENT"},
}


class CommonItemOut(BaseModel):
    dept_code: str
    item_code: str
    marked_by: str
    marked_at: datetime


class CommonItemList(BaseModel):
    items: list[CommonItemOut]


class MarkIn(BaseModel):
    #: Only super admins name another department; empty = the user's own.
    dept_code: str = Field("", max_length=50)


def _out(row: CommonItem) -> CommonItemOut:
    return CommonItemOut(dept_code=row.dept_code, item_code=row.item_code, marked_by=row.marked_by,
                         marked_at=row.created_at)


@router.get("", response_model=CommonItemList, summary="Common items of the user's department")
async def list_common(request: Request, user: CurrentUser, db: Db, dept_code: str = "") -> CommonItemList:
    actor = await current_actor(request, db, user)
    if actor.super_admin or actor.role == "ADMIN":
        dept: str | None = dept_code.strip().upper() or None
    else:
        dept = (await pos.position_of(db, user.employee_number)).dept_code
    return CommonItemList(items=[_out(r) for r in await svc.list_common(db, dept)])


@router.put("/{item_code}", response_model=CommonItemOut, summary="Mark an item common", responses=ERRORS)
async def mark(item_code: ItemCode, body: MarkIn, request: Request, user: CurrentUser, db: Db) -> CommonItemOut:
    actor = await current_actor(request, db, user)
    where = await pos.position_of(db, user.employee_number)
    row = await svc.mark(db, actor, where, item_code, common=True, dept_code=body.dept_code)
    assert row is not None
    return _out(row)


@router.delete("/{item_code}", status_code=status.HTTP_204_NO_CONTENT, summary="Unmark a common item",
               responses=ERRORS)
async def unmark(item_code: ItemCode, request: Request, user: CurrentUser, db: Db, dept_code: str = "") -> None:
    actor = await current_actor(request, db, user)
    where = await pos.position_of(db, user.employee_number)
    await svc.mark(db, actor, where, item_code, common=False, dept_code=dept_code)
