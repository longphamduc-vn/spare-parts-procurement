"""Purchase requisitions and their review history (``procurement_api.requisitions``).

A requisition travels as the web's ``RequisitionItem`` document, with ``reviewHistory`` filled by
the API. Every save names the ``version`` it read: another value answers 409
``REQUISITION_CHANGED``. Review steps are stamped with the logged-in user and the time.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import requisitions as svc
from procurement_api import scopes
from procurement_api.api.auth import CurrentUser
from procurement_api.auth.roles import role_of
from procurement_api.db import get_session
from procurement_api.errors import NotFoundError
from procurement_api.models import UserSession
from procurement_api.positions import position_of

router = APIRouter(prefix="/api/v1/requisitions", tags=["Requisitions"])
Db = Annotated[AsyncSession, Depends(get_session)]

MAX_CREATE = 500


class ReviewEventIn(BaseModel):
    """A ``ReviewEvent`` of the web. ``by``, ``byEmployeeId`` and ``at`` are set by the API;
    other fields (fields, quantity, reviewer, revision, outcome, onBehalfOf) are kept as sent."""

    model_config = ConfigDict(extra="allow")

    id: str | None = Field(None, max_length=80)
    action: str = Field(..., min_length=1, max_length=30)
    role: Literal["REQUESTOR", "REVIEWER", "ADMIN"]
    stage: str | None = Field(None, max_length=20)
    note: str | None = None


class RequisitionOut(BaseModel):
    requisition: dict[str, Any]
    #: Name it when saving.
    version: int
    updated_at: datetime
    updated_by: str


class RequisitionList(BaseModel):
    items: list[RequisitionOut]
    total: int


class CreateIn(BaseModel):
    requisitions: list[dict[str, Any]] = Field(..., min_length=1, max_length=MAX_CREATE)


class SaveIn(BaseModel):
    version: int
    requisition: dict[str, Any]
    #: Review steps saved with the change.
    events: list[ReviewEventIn] = Field(default_factory=list, max_length=20)


class ReviewIn(BaseModel):
    version: int
    event: ReviewEventIn
    #: The requisition as the step leaves it; omitted when the step changes nothing else.
    requisition: dict[str, Any] | None = None


def _out(stored: svc.Stored) -> RequisitionOut:
    return RequisitionOut(requisition=stored.document(), version=stored.row.version,
                          updated_at=stored.row.updated_at, updated_by=stored.row.updated_by)


async def current_actor(request: Request, db: AsyncSession, user: UserSession) -> svc.Actor:
    settings = request.app.state.settings
    info = await role_of(db, settings, user.sso_id)
    where = await position_of(db, user.employee_number)
    return svc.Actor(sso_id=user.sso_id, employee_id=user.employee_number,
                     name=user.employee_name, role=info.role, super_admin=info.is_super_admin, is_lead=info.is_lead,
                     scoped=settings.enforce_scopes, dept_code=where.dept_code, team_id=where.team_id,
                     part=where.part, process=where.process)


async def _request_actor(request: Request, user: CurrentUser, db: Db) -> svc.Actor:
    return await current_actor(request, db, user)


#: The logged-in user as an Actor (role, position, scopes), for routes that only need that.
CurrentActor = Annotated[svc.Actor, Depends(_request_actor)]


def _event(e: ReviewEventIn) -> dict[str, Any]:
    return e.model_dump(exclude_none=True)


OUT_OF_SCOPE = "REQUISITION_OUT_OF_SCOPE"


async def _check_create(db: AsyncSession, actor: svc.Actor, docs: list[dict[str, Any]]) -> None:
    """Engineers register for their own team, on their process or for common items."""
    if not actor.scoped or actor.scope("requisition.create") == "ALL":
        return
    for doc in docs:
        if not str(doc.get("team") or "").strip():
            doc["team"] = actor.team_id
        await scopes.check_team(db, actor, "requisition.create", str(doc["team"]), OUT_OF_SCOPE)
        await scopes.check_process(db, actor, "requisition.create", str(doc.get("processStep") or ""),
                                   str(doc.get("itemCode") or ""), OUT_OF_SCOPE)


async def _check_save(db: AsyncSession, actor: svc.Actor, requisition_id: str,
                      doc: dict[str, Any] | None) -> None:
    """LEC: requisitions of their department. Requestors: their own (checked by the service),
    moved only to a process they may register for."""
    if not actor.scoped:
        return
    row = (await svc.get(db, requisition_id)).row
    if not (await scopes.reach(db, actor, "requisition.read")).allows(row.team, row.requestor_employee_id):
        raise NotFoundError(f"Requisition {requisition_id} not found.", code="REQUISITION_NOT_FOUND")
    if actor.manages and not svc.owns(actor, row):
        await scopes.check_team(db, actor, "requisition.review", row.team, OUT_OF_SCOPE)
        if doc is not None and "team" in doc:
            await scopes.check_team(db, actor, "requisition.review", str(doc.get("team") or ""), OUT_OF_SCOPE)
    elif doc is not None:
        process, item = str(doc.get("processStep") or ""), str(doc.get("itemCode") or "")
        if (process, item) != (str(row.data.get("processStep") or ""), str(row.data.get("itemCode") or "")):
            await scopes.check_process(db, actor, "requisition.create", process, item, OUT_OF_SCOPE)


@dataclass
class ListQuery:
    """Query parameters of the list."""

    status_: Annotated[list[str] | None, Query(alias="status")] = None
    team: str = ""
    requestor: Annotated[str, Query(description="Employee number")] = ""
    item_code: str = ""
    batch_id: str = ""
    purpose: Annotated[Literal["", "PURCHASE", "QUOTE_ONLY"], Query(description="Purchase or quote only")] = ""
    limit: Annotated[int, Query(ge=1, le=2000)] = 500
    offset: Annotated[int, Query(ge=0)] = 0
    wide: Annotated[bool, Query(description="Lead of a part: the whole team")] = False


@router.get("", response_model=RequisitionList, summary="List requisitions")
async def list_requisitions(
    request: Request, user: CurrentUser, db: Db, q: Annotated[ListQuery, Depends()],
) -> RequisitionList:
    reach = await scopes.reach(db, await current_actor(request, db, user), "requisition.read", wide=q.wide)
    filt = svc.RequisitionFilter(statuses=q.status_, team=q.team, requestor=q.requestor, item_code=q.item_code,
                                 batch_id=q.batch_id, purpose=q.purpose, limit=q.limit, offset=q.offset)
    rows, total = await svc.list_requisitions(db, filt, teams=reach.teams, requestors=reach.requestors)
    return RequisitionList(items=[_out(r) for r in rows], total=total)


@router.get("/{requisition_id}", response_model=RequisitionOut, summary="Read a requisition")
async def get_requisition(requisition_id: str, request: Request, user: CurrentUser, db: Db) -> RequisitionOut:
    stored = await svc.get(db, requisition_id)
    reach = await scopes.reach(db, await current_actor(request, db, user), "requisition.read", wide=True)
    if not reach.allows(stored.row.team, stored.row.requestor_employee_id):
        raise NotFoundError(f"Requisition {requisition_id} not found.", code="REQUISITION_NOT_FOUND")
    return _out(stored)


@router.post("", response_model=RequisitionList, status_code=status.HTTP_201_CREATED,
             summary="Register requisitions")
async def create_requisitions(body: CreateIn, request: Request, user: CurrentUser, db: Db) -> RequisitionList:
    actor = await current_actor(request, db, user)
    docs = [dict(d) for d in body.requisitions]
    if actor.can("requisition.create"):
        await _check_create(db, actor, docs)
    stored = await svc.create(db, actor, docs)
    return RequisitionList(items=[_out(s) for s in stored], total=len(stored))


@router.put("/{requisition_id}", response_model=RequisitionOut, summary="Save a requisition")
async def save_requisition(
    requisition_id: str, body: SaveIn, request: Request, user: CurrentUser, db: Db,
) -> RequisitionOut:
    actor = await current_actor(request, db, user)
    await _check_save(db, actor, requisition_id, body.requisition)
    stored = await svc.save(db, actor, requisition_id,
                            svc.Change(body.version, body.requisition, [_event(e) for e in body.events]))
    return _out(stored)


@router.post("/{requisition_id}/review", response_model=RequisitionOut, summary="Record a review step")
async def review_requisition(
    requisition_id: str, body: ReviewIn, request: Request, user: CurrentUser, db: Db,
) -> RequisitionOut:
    actor = await current_actor(request, db, user)
    await _check_save(db, actor, requisition_id, body.requisition)
    stored = await svc.save(db, actor, requisition_id, svc.Change(body.version, body.requisition, [_event(body.event)]))
    return _out(stored)
