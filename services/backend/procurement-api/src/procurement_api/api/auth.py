"""Who is calling.

* Services: ``X-API-Key`` header (PROCUREMENT_API_KEY / PROCUREMENT_API_ADMIN_KEY), as in ops-workflow.
* Users of procurement-web: ``Authorization: Bearer <session token>`` from ``POST /api/v1/auth/login``.
"""

from __future__ import annotations

import hmac
from typing import Annotated, Any

from fastapi import Depends, HTTPException, Request, Security, status
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import run_context
from procurement_api.auth import permissions as perms
from procurement_api.auth.roles import role_of
from procurement_api.auth.sessions import find_active_session
from procurement_api.db import get_session
from procurement_api.errors import ForbiddenError
from procurement_api.models import UserSession
from procurement_api.settings import ApiConsumer, Settings

api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)
bearer = HTTPBearer(auto_error=False, description="Session token from POST /api/v1/auth/login")


def _lookup(settings: Settings, key: str) -> ApiConsumer | None:
    for configured, consumer in settings.api_keys.items():
        if hmac.compare_digest(configured.encode("utf-8"), key.encode("utf-8")):
            return consumer
    return None


async def get_consumer(
    request: Request,
    api_key: Annotated[str | None, Security(api_key_header)] = None,
) -> ApiConsumer:
    """Resolve the caller from its API key, or answer 401."""
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing API key. Provide the 'X-API-Key' header.",
            headers={"WWW-Authenticate": "ApiKey"},
        )
    settings: Settings = request.app.state.settings
    consumer = _lookup(settings, api_key)
    if consumer is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid API key.",
            headers={"WWW-Authenticate": "ApiKey"},
        )
    return consumer


async def require_admin(
    consumer: Annotated[ApiConsumer, Depends(get_consumer)],
) -> ApiConsumer:
    if not consumer.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin key required.")
    return consumer


Consumer = Annotated[ApiConsumer, Depends(get_consumer)]
Admin = Annotated[ApiConsumer, Depends(require_admin)]


async def get_current_user(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_session)],
    creds: Annotated[HTTPAuthorizationCredentials | None, Security(bearer)] = None,
) -> UserSession:
    """The logged-in user's session, or 401 (code SESSION_INVALID): the web then logs in again.

    Also notes who does what (``run_context``), for the workflow runs this request starts."""
    row = await find_active_session(db, creds.credentials) if creds else None
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not logged in or the session has expired.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    route = request.scope.get("route")
    run_context.set_context(run_context.RunContext(
        actor_id=row.sso_id,
        actor_name=" ".join(p for p in (row.employee_number, row.employee_name) if p),
        action=(getattr(route, "summary", None) or getattr(route, "name", None) or request.url.path),
        screen=request.headers.get("X-Screen", "").strip(),
    ))
    return row


async def require_diagnostic_access(
    request: Request,
    api_key: Annotated[str | None, Security(api_key_header)] = None,
) -> None:
    """Open in development; elsewhere only with the admin key."""
    settings: Settings = request.app.state.settings
    if settings.is_development:
        return
    consumer = _lookup(settings, api_key) if api_key else None
    if consumer is None or not consumer.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin key required.")


CurrentUser = Annotated[UserSession, Depends(get_current_user)]


def require(*permissions: str) -> Any:
    """Dependency: a logged-in user who has one of ``permissions`` (auth/permissions.py), or 403."""
    for p in permissions:
        perms.scope_of("", p)  # unknown names fail at import, not at the first call

    async def check(
        request: Request,
        user: CurrentUser,
        db: Annotated[AsyncSession, Depends(get_session)],
    ) -> UserSession:
        info = await role_of(db, request.app.state.settings, user.sso_id)
        if not any(perms.scope_of(info.role, p, super_admin=info.is_super_admin) for p in permissions):
            raise ForbiddenError(f"Your role ({info.role}) may not do this: needs {' or '.join(permissions)}.",
                                 code="PERMISSION_DENIED")
        return user

    return Depends(check)


def require_all(*permissions: str) -> Any:
    """Dependency: a logged-in user who has every one of ``permissions``, or 403."""
    checks = [require(p).dependency for p in permissions]

    async def check(request: Request, user: CurrentUser,
                    db: Annotated[AsyncSession, Depends(get_session)]) -> UserSession:
        for one in checks:
            await one(request, user, db)
        return user

    return Depends(check)


def allowed(*permissions: str) -> Any:
    """``Annotated`` type of a route parameter: the user, who has one of ``permissions``."""
    return Annotated[UserSession, require(*permissions)]


#: People (Settings > People): ADMIN, LEC.
PersonnelEditor = Annotated[UserSession, require("personnel.edit")]
#: Loading and syncing items: ADMIN.
ItemLoader = Annotated[UserSession, require("items.load")]
#: Granting roles: ADMIN.
RoleGranter = Annotated[UserSession, require("users.role.grant")]
