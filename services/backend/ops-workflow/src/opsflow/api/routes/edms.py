"""API routes for EDMS SSO authentication (requires the ``edms:auth`` scope)."""

import asyncio
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from opsflow.api.auth import AuthenticatedConsumer, require_scope
from opsflow.auth.edms_auth import EDMSAuth

router = APIRouter(prefix="/auth/edms", tags=["EDMS Authentication"])

_edms_auth_instance: EDMSAuth | None = None
_edms_lock = asyncio.Lock()


def _get_edms() -> EDMSAuth:
    global _edms_auth_instance
    if _edms_auth_instance is None:
        _edms_auth_instance = EDMSAuth()
    return _edms_auth_instance


class EDMSAuthResponse(BaseModel):
    success: bool
    message: str
    edms_host: str
    sso_host: str
    has_token: bool = False
    cookies_present: list[str] = []


@router.get("/status", response_model=dict[str, Any])
async def get_edms_status(
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("edms:auth"))],
) -> dict[str, Any]:
    """Check EDMS SSO authentication status and configuration (no secrets returned)."""
    edms = _get_edms()
    return {
        "is_authenticated": edms.is_authenticated,
        "edms_host": edms.HOST,
        "sso_host": edms.SSO_HOST,
        "ws_agent_url": edms.WS_AGENT_URL,
        "has_token": edms.last_token is not None,
        "cookies": list(edms.session_cookies.keys()),
        "dependencies_available": edms.dependencies_available,
    }


@router.post("/authenticate", response_model=EDMSAuthResponse)
async def trigger_edms_authenticate(
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("edms:auth"))],
) -> EDMSAuthResponse:
    """Execute SSO authentication against the local SSO agent and EDMS.

    The blocking HTTP/WebSocket client runs in a worker thread so the event
    loop is never blocked; concurrent requests are serialized.
    """
    edms = _get_edms()
    async with _edms_lock:
        success = await asyncio.to_thread(edms.authenticate)
    return EDMSAuthResponse(
        success=success,
        message="EDMS SSO authentication successful"
        if success
        else "EDMS SSO authentication failed (check the local SSO agent and EDMS_* settings)",
        edms_host=edms.HOST,
        sso_host=edms.SSO_HOST,
        has_token=edms.last_token is not None,
        cookies_present=list(edms.session_cookies.keys()),
    )
