"""The organisation tree (Settings > Organisation): Plant > Department > Team > Part > Unit.

Reading: any signed-in user. Saving (``POST /bulk``): nodes to add or change and codes to delete,
all or nothing (``org_save``); a rejected batch answers 422 ``ORG_INVALID`` with
``errors: [{key, field, code, message}]``. ADMIN (``master.department.edit``) changes any node; an
LEC (``master.org.edit``) the teams, parts and units of their department; the budget needs
``master.budget.edit``.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import org_save
from procurement_api.api.auth import CurrentUser, require
from procurement_api.api.routes.requisitions import current_actor
from procurement_api.auth import permissions as perms
from procurement_api.db import get_session
from procurement_api.models import UserSession
from procurement_api.models.org import ORG_LEVELS
from procurement_api.requisitions import Actor

router = APIRouter(prefix="/api/v1/org", tags=["Organisation"])
Db = Annotated[AsyncSession, Depends(get_session)]
OrgEditor = Annotated[UserSession, require("master.org.edit", "master.department.edit")]
MAX_BATCH = 5000


class NodeIn(BaseModel):
    code: str = Field(..., max_length=50, description="EMS department code (a plant: the EMS organizationId)")
    level: str = Field(..., max_length=20, description=" | ".join(ORG_LEVELS))
    parent_code: str | None = Field(None, max_length=50, description="The node one level up; none for a plant")
    ems_code: str | None = Field(None, max_length=50, description="EMS code when `code` is not one")
    ems_name: str = Field("", max_length=300, description="Name EMS gives the node (filled from EMS, not typed)")
    budget_code: str | None = Field(None, max_length=50,
                                    description="The node itself or an ancestor; none: the parent's (master.budget.edit)")
    is_active: bool = True
    note: str = Field("", max_length=1000)
    processes: list[str] | None = Field(
        None, description="Process codes: a team's in their order; a part's or unit's inside the team's. "
                          "Left out: kept")
    #: ``updated_at`` of the node as it was read; another value means someone changed it since.
    updated_at: str | None = None


class NodeOut(BaseModel):
    code: str
    level: str
    parent_code: str | None
    ems_code: str | None
    ems_name: str
    budget_code: str | None
    is_active: bool
    note: str
    #: A team's processes in order; a part's or unit's in the team's order; a plant's or department's: its teams'.
    processes: list[str]
    #: The processes stored on the node itself.
    own_processes: list[str]
    #: The team at or above the node ("" above team level).
    team_code: str
    #: The department above the node ("" for a plant).
    dept_code: str
    #: The budget the node spends: the first budget_code up the tree, else its team.
    effective_budget_code: str
    updated_by: str
    created_at: str | None
    updated_at: str | None


class NodesOut(BaseModel):
    items: list[NodeOut]


class BatchIn(BaseModel):
    upserts: list[NodeIn] = Field(default_factory=list, max_length=MAX_BATCH)
    deletes: list[str] = Field(default_factory=list, max_length=MAX_BATCH)


class BatchOut(BaseModel):
    created: list[str]
    updated: list[str]
    deleted: list[str]


@router.get("", response_model=NodesOut, summary="Every node of the organisation, plant to unit")
async def list_nodes(_user: CurrentUser, db: Db) -> NodesOut:
    return NodesOut(items=[NodeOut(**n) for n in await org_save.list_nodes(db)])


def _limits(actor: Actor) -> org_save.Limits:
    """ADMIN: any node; an LEC (scope DEPT): their department's teams, parts and units."""
    dept = None
    if actor.scoped and actor.scope("master.department.edit") is None \
            and actor.scope("master.org.edit") == perms.DEPT:
        dept = actor.dept_code
    return org_save.Limits(dept=dept, budget_edit=actor.can("master.budget.edit"))


@router.post("/bulk", response_model=BatchOut,
             summary="Save nodes (add, change, delete; all or nothing)",
             responses={403: {"description": "PERMISSION_DENIED, BUDGET_EDIT_FORBIDDEN"},
                        422: {"description": "ORG_INVALID"}})
async def save_nodes(body: BatchIn, request: Request, user: OrgEditor, db: Db) -> BatchOut:
    actor = await current_actor(request, db, user)
    # Who changed a node is shown by employee number (VH…); the login id only when there is none.
    who = user.employee_number or user.sso_id
    result = await org_save.save(db, [n.model_dump() for n in body.upserts], body.deletes, who, _limits(actor))
    return BatchOut(**result)
