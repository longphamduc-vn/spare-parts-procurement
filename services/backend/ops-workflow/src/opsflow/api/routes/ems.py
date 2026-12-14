"""The engine's EMS session (connector ``auth: {type: ems}``), scope ``edms:auth``.

``GET /api/v1/auth/ems/session``: is it logged in, how many logins, failures and backoff.
``POST /api/v1/auth/ems/session/login``: log in now if there is no session yet (checks SSO on
this PC without running a workflow). Follows the same rules as a workflow call: an existing
session is reused, and during the wait after a failed login nothing is sent to SSO / EMS.
Never returns cookies or the ssoId.
"""

import os
from typing import Annotated, Any

from fastapi import APIRouter, Depends

from opsflow.api.auth import AuthenticatedConsumer, require_scope
from opsflow.connectors.nexacro.ems_session import ems_sessions, get_ems_session

router = APIRouter(prefix="/auth/ems", tags=["EMS session"])

Scope = Annotated[AuthenticatedConsumer, Depends(require_scope("edms:auth"))]


def _base_url() -> str:
    return (os.getenv("EMS_BASE_URL", "").strip() or "http://127.0.0.1:9000").rstrip("/")


@router.get("/session", response_model=dict[str, Any])
async def ems_session_status(_: Scope) -> dict[str, Any]:
    """Sessions made so far (one per EMS base URL); none before the first ``ems`` call."""
    return {"sessions": [s.status() for s in ems_sessions()]}


@router.post("/session/login", response_model=dict[str, Any])
async def ems_session_login(_: Scope) -> dict[str, Any]:
    """Log in to the EMS of ``EMS_BASE_URL`` unless already logged in."""
    from ems_auth import LoginError

    shared = get_ems_session(_base_url())
    try:
        state = await shared.current()
    except LoginError as exc:
        return {"ok": False, "code": exc.code, "step": exc.step, "detail": exc.detail,
                **shared.status()}
    return {"ok": True, "employee_number": state.user.employee_number,
            "department_name": state.user.department_name, **shared.status()}
