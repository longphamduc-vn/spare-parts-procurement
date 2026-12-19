"""Users of procurement-web: their roles and positions (docs/plans/permissions-plan.md).

Super admins (PROCUREMENT_API_SUPER_ADMINS) are always ADMIN and alone may grant or remove
ADMIN; any ADMIN may grant the other roles. Positions (team, part, process): ``positions.py``.
The list is for ADMIN (everyone) and LEC (people of their department and people not placed yet).
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import positions as pos
from procurement_api.api.auth import CurrentUser, RoleGranter, require
from procurement_api.api.routes.requisitions import current_actor
from procurement_api.auth.login_log import history as login_history
from procurement_api.auth.roles import Granter, RoleInfo, list_users, role_history, set_role
from procurement_api.auth.sessions import as_utc
from procurement_api.db import get_session
from procurement_api.models import UserSession
from procurement_api.settings import ROLES, Settings

router = APIRouter(prefix="/api/v1/users", tags=["Users"])

SsoIdPath = Annotated[str, Path(max_length=100, description="Login name (EMS ssoId)")]


class UserRoleOut(BaseModel):
    sso_id: str
    role: str
    is_super_admin: bool
    #: False: the default role (nobody granted one).
    granted: bool
    #: A lead of their organisation node (set in People).
    is_lead: bool = False
    employee_name: str
    employee_number: str
    department_name: str
    role_granted_by: str | None
    role_granted_at: datetime | None
    last_login_at: datetime | None
    #: Where they work (empty when not in People): department, team, part, process.
    dept_code: str = ""
    team: str = ""
    part: str = ""
    process: str = ""


class UserList(BaseModel):
    roles: list[str]
    default_role: str
    users: list[UserRoleOut]


class RoleIn(BaseModel):
    role: str


class PositionIn(BaseModel):
    """Fields to change; a field left out keeps its value. Engineers send only ``process``."""

    team: str | None = Field(None, max_length=50, description="Team code (a TEAM node of /api/v1/org)")
    part: str | None = Field(None, max_length=50, description="Part code; empty = the whole team")
    process: str | None = Field(None, max_length=50)


class PositionOut(BaseModel):
    dept_code: str
    team: str
    team_id: str
    part: str
    process: str

UserLister = Annotated[UserSession, require("users.role.grant", "personnel.edit")]


def _out(info: RoleInfo, where: pos.Position | None = None) -> UserRoleOut:
    where = where or pos.Position()
    return UserRoleOut(
        dept_code=where.dept_code,
        team=where.team,
        part=where.part,
        process=where.process,
        sso_id=info.sso_id,
        role=info.role,
        is_super_admin=info.is_super_admin,
        granted=info.granted,
        is_lead=info.is_lead,
        employee_name=info.employee_name,
        employee_number=info.employee_number,
        department_name=info.department_name,
        role_granted_by=info.role_granted_by,
        role_granted_at=as_utc(info.role_granted_at) if info.role_granted_at else None,
        last_login_at=as_utc(info.last_login_at) if info.last_login_at else None,
    )


class RoleChangeOut(BaseModel):
    employee_no: str
    #: role | is_lead
    field: str
    old_value: str
    new_value: str
    #: Employee number (else login name) of who changed it.
    changed_by: str
    changed_at: datetime


class RoleHistory(BaseModel):
    changes: list[RoleChangeOut]


@router.get("/role-history", response_model=RoleHistory, summary="Latest role changes (ADMIN)")
async def roles_changed(
    _user: Annotated[UserSession, require("audit.read")],
    db: Annotated[AsyncSession, Depends(get_session)],
    employee_no: str = "",
    limit: Annotated[int, Query(ge=1, le=1000)] = 200,
) -> RoleHistory:
    rows = await role_history(db, employee_no, limit)
    return RoleHistory(changes=[RoleChangeOut(employee_no=r.employee_no, field=r.field, old_value=r.old_value,
                                              new_value=r.new_value, changed_by=r.changed_by,
                                              changed_at=as_utc(r.changed_at)) for r in rows])


class LoginEventOut(BaseModel):
    at: datetime
    #: login | failed | logout
    event: str
    #: sso | windows
    method: str
    sso_id: str
    employee_number: str
    employee_name: str
    #: Error code of a failed sign-in.
    code: str
    client_ip: str
    user_agent: str


class LoginHistory(BaseModel):
    events: list[LoginEventOut]


@router.get("/login-history", response_model=LoginHistory, summary="Latest sign-ins and sign-outs (ADMIN)")
async def logins(
    _user: Annotated[UserSession, require("audit.read")],
    db: Annotated[AsyncSession, Depends(get_session)],
    sso_id: str = "",
    event: Annotated[Literal["", "login", "failed", "logout"], Query()] = "",
    limit: Annotated[int, Query(ge=1, le=1000)] = 200,
) -> LoginHistory:
    rows = await login_history(db, sso_id, event, limit)
    return LoginHistory(events=[LoginEventOut.model_validate(r, from_attributes=True) for r in rows])


@router.get("", response_model=UserList, summary="Users and their roles")
async def users(
    request: Request, user: UserLister, db: Annotated[AsyncSession, Depends(get_session)]
) -> UserList:
    settings: Settings = request.app.state.settings
    actor = await current_actor(request, db, user)
    where = await pos.positions(db)
    listed = [(i, where.get(i.employee_number.upper(), pos.Position())) for i in await list_users(db, settings)]
    if not actor.can("users.role.grant"):
        # LEC: people of their department, and people not placed in any department yet.
        mine = where.get(actor.employee_id.upper(), pos.Position()).dept_code
        listed = [(i, w) for i, w in listed if w.dept_code in ("", mine) and not i.is_super_admin]
    return UserList(roles=list(ROLES), default_role=settings.default_role,
                    users=[_out(i, w) for i, w in listed])


@router.put(
    "/{sso_id}/position",
    response_model=PositionOut,
    summary="Place a user: team, part, process",
    responses={403: {"description": "POSITION_FORBIDDEN"}, 404: {"description": "USER_NOT_FOUND"},
               422: {"description": "POSITION_INVALID"}},
)
async def place(
    request: Request,
    sso_id: SsoIdPath,
    body: PositionIn,
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_session)],
) -> PositionOut:
    actor = await current_actor(request, db, user)
    mine = await pos.position_of(db, user.employee_number)
    where = await pos.set_position(db, actor, mine, sso_id, team=body.team, part=body.part, process=body.process)
    return PositionOut(**where.as_dict())


@router.put(
    "/{sso_id}/role",
    response_model=UserRoleOut,
    summary="Grant a role (also to someone who has not logged in yet)",
    responses={
        403: {"description": "SUPER_ADMIN_REQUIRED: granting or removing ADMIN"},
        409: {"description": "ROLE_LOCKED: the user is a super admin"},
        422: {"description": "ROLE_INVALID, SSOID_INVALID"},
    },
)
async def grant(
    request: Request,
    sso_id: SsoIdPath,
    body: RoleIn,
    admin: RoleGranter,
    db: Annotated[AsyncSession, Depends(get_session)],
) -> UserRoleOut:
    granter = Granter(admin.sso_id, admin.employee_number or "")
    return _out(await set_role(db, request.app.state.settings, granter, sso_id, body.role))


@router.delete(
    "/{sso_id}/role",
    response_model=UserRoleOut,
    summary="Back to the default role",
)
async def revoke(
    request: Request,
    sso_id: SsoIdPath,
    admin: RoleGranter,
    db: Annotated[AsyncSession, Depends(get_session)],
) -> UserRoleOut:
    granter = Granter(admin.sso_id, admin.employee_number or "")
    return _out(await set_role(db, request.app.state.settings, granter, sso_id, None))
