"""Login of procurement-web users.

The web calls ``GET /auth/config`` and ``GET /auth/session`` on start; without a valid session
it calls ``POST /auth/login`` with the token the SSO agent on the user's machine gave the
browser (``token_from_browser``); the simulated SSO of ems-simulation is asked by this service.
"""

from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Annotated, Any, Literal

from ems_auth.config import simulator_hosts
from ems_auth.ems import EmsUser
from ems_auth.errors import SSO_LOGIN_REQUIRED_CODES, LoginError
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.api.auth import CurrentUser, require_diagnostic_access
from procurement_api.auth import permissions as perms
from procurement_api.auth.authenticator import Authenticator
from procurement_api.auth.login_log import Entry, record
from procurement_api.auth.roles import record_login, role_of
from procurement_api.auth.sessions import as_utc, create_session, revoke_session
from procurement_api.db import get_session
from procurement_api.errors import AppError
from procurement_api.models import UserSession
from procurement_api.positions import position_of
from procurement_api.settings import Settings

router = APIRouter(prefix="/api/v1/auth", tags=["Auth"])


class AuthConfig(BaseModel):
    #: The first login method (methods[0]); kept for older web builds.
    mode: Literal["sso", "windows"] = "sso"
    #: Login methods in the order the web tries them (PROCUREMENT_API_AUTH_MODE): "sso" with
    #: POST /auth/login, "windows" with GET /auth/windows (both through the web's /papi proxy).
    methods: list[str] = Field(default_factory=lambda: ["sso"])
    #: EMS or SSO settings point at ems-simulation (the web shows a SIMULATED EMS label).
    ems_simulated: bool = False
    session_hours: int
    sso_agent_url: str | None = None
    #: The browser asks the agent on its machine (sso_agent_url) with agent_request, then sends
    #: the token to POST /auth/login.
    token_from_browser: bool = False
    agent_request: str = ""
    ssoid_source_configured: bool = False
    #: Error codes after which the web should ask the user to log in to SSO and retry.
    sso_login_required_codes: list[str]


class LoginRequest(BaseModel):
    #: Token from the SSO agent on the user's machine; required when token_from_browser.
    sso_token: str | None = Field(default=None, max_length=4096)


class SessionUser(BaseModel):
    sso_id: str
    user_id: str
    employee_number: str
    employee_name: str
    department_code: str
    department_name: str
    organization_id: str


class SessionInfo(BaseModel):
    user: SessionUser
    #: "sso" or "windows"; "dev" only on a session opened before the dev login was removed.
    auth_method: Literal["sso", "windows", "dev"]
    expires_at: datetime
    #: Role in procurement-web (ADMIN, REQUESTOR, LEC, VIEWER), read on each call.
    role: str
    #: Listed in PROCUREMENT_API_SUPER_ADMINS: always ADMIN, may grant ADMIN.
    is_super_admin: bool = False
    #: A lead of their organisation node: reads as a Lead where the role gives nothing.
    is_lead: bool = False
    #: What the user may do: permission -> scope (auth/permissions.py).
    permissions: dict[str, str] = Field(default_factory=dict)
    #: Where the user works (People): dept_code, team, team_id, part, process; empty when not placed.
    position: dict[str, str] = Field(default_factory=dict)


class LoginResponse(SessionInfo):
    token: str


class DiagnoseStep(BaseModel):
    step: str
    ok: bool
    detail: str = ""
    status_code: int | None = None
    url: str | None = None
    #: Cookie names only, never values.
    cookie_names: list[str] = Field(default_factory=list)


class DiagnoseReport(BaseModel):
    mode: str
    ok: bool
    code: str | None = None
    detail: str | None = None
    #: The ssoId SSO gave (encrypted value EMS expects), when that step worked.
    sso_id: str | None = None
    start_url: str
    ssoid_source: str
    sso_agent_url: str
    #: What the agent is asked for (sso.agent_target of the endpoint map) and the Origin sent.
    agent_request: str
    agent_origin: str
    steps: list[DiagnoseStep]


async def _info(db: AsyncSession, settings: Settings, row: UserSession) -> dict[str, Any]:
    role = await role_of(db, settings, row)
    return {
        "role": role.role,
        "is_super_admin": role.is_super_admin,
        "is_lead": role.is_lead,
        "permissions": perms.permissions_for(role.role, super_admin=role.is_super_admin, is_lead=role.is_lead),
        "position": (await position_of(db, row.employee_number)).as_dict(),
        "user": SessionUser(
            sso_id=row.sso_id,
            user_id=row.user_id,
            employee_number=row.employee_number,
            employee_name=row.employee_name,
            department_code=row.department_code,
            department_name=row.department_name,
            organization_id=row.organization_id,
        ),
        "auth_method": row.auth_method,
        "expires_at": as_utc(row.expires_at),
    }


@router.get("/config", response_model=AuthConfig, summary="Login mode (public)")
async def auth_config(request: Request) -> AuthConfig:
    settings: Settings = request.app.state.settings
    authenticator: Authenticator = request.app.state.authenticator
    a = settings.auth
    return AuthConfig(
        mode="windows" if a.methods[0] == "windows" else "sso",
        methods=list(a.methods),
        token_from_browser=authenticator.token_from_browser,
        agent_request=authenticator.sso.agent_request(),
        ems_simulated=bool(simulator_hosts(a)),
        session_hours=a.session_hours,
        sso_agent_url=a.sso_agent_url,
        ssoid_source_configured=bool(a.ssoid_source),
        sso_login_required_codes=sorted(SSO_LOGIN_REQUIRED_CODES),
    )


@router.post(
    "/login",
    response_model=LoginResponse,
    summary="Log in through SSO with the token of the user's SSO agent",
    responses={
        400: {"description": "SSO_TOKEN_REQUIRED, SSO_LOGIN_DISABLED (Windows login only)"},
        401: {"description": "SSO_NOT_LOGGED_IN, EMS_LOGIN_REJECTED, EMS_USER_NOT_FOUND"},
        403: {"description": "EMS_NO_EMPLOYEE_NUMBER"},
        502: {"description": "SSO or EMS step failed (SSO_*, SSOID_NOT_FOUND, EMS_*)"},
        503: {"description": "SSO_AGENT_UNAVAILABLE, SSOID_SOURCE_NOT_CONFIGURED"},
    },
)
async def login(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_session)],
    body: LoginRequest | None = None,
) -> LoginResponse:
    settings: Settings = request.app.state.settings
    if "sso" not in settings.auth.methods:
        raise AppError("SSO login is off: log in with the Windows account (GET /auth/windows).",
                       code="SSO_LOGIN_DISABLED", status_code=400)
    authenticator: Authenticator = request.app.state.authenticator
    lock: asyncio.Lock = request.app.state.login_lock
    try:
        async with lock:  # the simulated agent answers one handshake at a time
            user = await asyncio.to_thread(authenticator.login, body.sso_token if body else None)
    except LoginError as exc:
        await record(db, request, Entry("failed", authenticator.mode, code=exc.code))
        raise
    return await open_session(request, db, user, authenticator.mode)


async def open_session(request: Request, db: AsyncSession, user: EmsUser, method: str) -> LoginResponse:
    """A new session for a user EMS knows: keeps the profile, links the person in People and
    writes the login log."""
    settings: Settings = request.app.state.settings
    if not user.employee_number.strip():
        # The employee number is who the user is in this app (owners, roles, "updated by").
        await record(db, request, Entry("failed", method, sso_id=user.sso_id, code="EMS_NO_EMPLOYEE_NUMBER"))
        raise AppError(f"EMS gave no employee number for {user.sso_id}: ask an admin to check the "
                       "EMS directory.", code="EMS_NO_EMPLOYEE_NUMBER", status_code=403)
    token, row = await create_session(db, user, method=method, hours=settings.auth.session_hours)
    await record_login(db, settings, user)
    await record(db, request, Entry.of("login", method, user))
    return LoginResponse(token=token, **await _info(db, settings, row))


@router.get("/session", response_model=SessionInfo, summary="Check the current session")
async def current_session(
    request: Request, user: CurrentUser, db: Annotated[AsyncSession, Depends(get_session)]
) -> SessionInfo:
    return SessionInfo(**await _info(db, request.app.state.settings, user))


@router.post("/logout", status_code=204, summary="End the current session")
async def logout(
    request: Request, user: CurrentUser, db: Annotated[AsyncSession, Depends(get_session)]
) -> None:
    # Same request-scoped DB session as the CurrentUser dependency (FastAPI caches it).
    entry = Entry.of("logout", user.auth_method, user)
    await revoke_session(db, user)
    await record(db, request, entry)


@router.post(
    "/sso/diagnose",
    response_model=DiagnoseReport,
    summary="Run the SSO steps and report each one (development, or admin key)",
    dependencies=[Depends(require_diagnostic_access)],
)
async def sso_diagnose(request: Request) -> DiagnoseReport:
    authenticator: Authenticator = request.app.state.authenticator
    lock: asyncio.Lock = request.app.state.login_lock
    async with lock:
        report = await asyncio.to_thread(authenticator.diagnose)
    return DiagnoseReport(**report)
