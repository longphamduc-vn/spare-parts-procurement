"""Windows login of procurement-web (PROCUREMENT_API_AUTH_MODE has windows), see auth/windows.py.

The web calls ``GET /api/v1/auth/windows`` on this API's own port with credentials; the browser
answers the ``401 WWW-Authenticate: Negotiate`` challenges by itself.
"""

from __future__ import annotations

import asyncio
import base64
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.api.routes.auth import LoginResponse, open_session
from procurement_api.auth.login_log import Entry, record
from procurement_api.auth.windows import WindowsAuthenticator, employee_of, parse_token
from procurement_api.db import get_session
from procurement_api.errors import AppError
from procurement_api.settings import Settings

router = APIRouter(prefix="/api/v1/auth", tags=["Auth"])


def _challenge(out_token: bytes | None = None) -> JSONResponse:
    value = "Negotiate" + (f" {base64.b64encode(out_token).decode()}" if out_token else "")
    return JSONResponse(
        {"code": "WINDOWS_AUTH_REQUIRED", "detail": "Log in with your Windows account."},
        status_code=401,
        headers={"WWW-Authenticate": value},
    )


@router.get(
    "/windows",
    response_model=LoginResponse,
    summary="Log in with the Windows account of the browser's user (windows mode)",
    responses={
        401: {"description": "WINDOWS_AUTH_REQUIRED (Negotiate challenge), WINDOWS_AUTH_FAILED"},
        403: {"description": "WINDOWS_DOMAIN_NOT_ALLOWED, WINDOWS_USER_NOT_IN_EMS"},
        404: {"description": "WINDOWS_LOGIN_OFF (PROCUREMENT_API_AUTH_MODE has no windows)"},
    },
)
async def windows_login(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_session)],
) -> LoginResponse | JSONResponse:
    settings: Settings = request.app.state.settings
    if not settings.auth.windows_enabled:
        raise AppError("The Windows login is off (PROCUREMENT_API_AUTH_MODE).",
                       code="WINDOWS_LOGIN_OFF", status_code=404)
    token = parse_token(request.headers.get("authorization", ""))
    if token is None:
        return _challenge()
    windows: WindowsAuthenticator = request.app.state.windows_auth
    client = request.client
    connection = f"{client.host}:{client.port}" if client else ""
    account = ""
    try:
        step = await asyncio.to_thread(windows.step, connection, token)
        if step.account is None:
            return _challenge(step.out_token)  # NTLM: the browser answers on the same connection
        account = step.account
        user = await employee_of(request.app.state.directory, account)
    except AppError as exc:
        await record(db, request, Entry("failed", "windows", sso_id=account, code=exc.code))
        raise
    return await open_session(request, db, user, "windows")
