"""EDMS SSO Authentication module for ops-workflow.

Handles WebSocket connection to local SSO agent (port 28083),
retrieves the TS-SSO token, exchanges it for an authenticated session cookie,
and maintains the EDMS session for subsequent drawing/document queries and CAD validation.
Hosts are configured via EDMS_HOST, EDMS_SSO_HOST and EDMS_WS_AGENT_URL.
Requires the optional extra: pip install "opsflow[edms]".
"""

from __future__ import annotations

import logging
import os
import traceback
from collections.abc import Callable
from typing import Any

try:
    import requests
except ImportError:
    requests = None  # type: ignore[assignment]

try:
    import websocket  # type: ignore[import-not-found,import-untyped,unused-ignore]
except ImportError:
    websocket = None  # type: ignore[assignment,unused-ignore]

logger = logging.getLogger(__name__)


def _sso_names() -> dict[str, Any]:
    """The SSO pages of the endpoint map (ems-auth), or the neutral ones of ems-simulation."""
    try:
        from ems_auth.endpoints import section
    except ImportError:
        return {"exchange_path": "/sso/exchange", "edms_start_page": "/edms/main",
                "agent_target": "sso://{sso_host}/GETTOKEN", "agent_query": "?apiroot=/sso&protocol=http"}
    return section("sso")


class EDMSAuth:
    """Handles WebSocket connection to retrieve SSO Token and exchange for EDMS session cookie."""

    HOST: str = os.getenv("EDMS_HOST", "http://edms.example.corp:8080")
    SSO_HOST: str = os.getenv("EDMS_SSO_HOST", "http://im.example.corp:8088")
    WS_AGENT_URL: str = os.getenv("EDMS_WS_AGENT_URL", "ws://127.0.0.1:28083/")

    def __init__(
        self,
        session: Any = None,
        host: str | None = None,
        sso_host: str | None = None,
        ws_agent_url: str | None = None,
        log_callback: Callable[[str], None] | None = None,
    ) -> None:
        if session is not None:
            self.session = session
        elif requests is not None:
            self.session = requests.Session()
        else:
            self.session = None

        if host:
            self.HOST = host
        if sso_host:
            self.SSO_HOST = sso_host
        if ws_agent_url:
            self.WS_AGENT_URL = ws_agent_url

        self.log_callback = log_callback
        self.is_authenticated: bool = False
        self.last_token: str | None = None
        self.session_cookies: dict[str, str] = {}

    @property
    def dependencies_available(self) -> bool:
        """Whether the optional requests / websocket-client packages are installed."""
        return requests is not None and websocket is not None

    def _log(self, message: str) -> None:
        logger.info(message)
        if self.log_callback:
            self.log_callback(message)

    def _get_sso_token(self) -> str:
        """Connect to local SSO WebSocket agent on port 28083 and request GETTOKEN."""
        if websocket is None:
            raise RuntimeError("websocket-client package is required for local SSO agent connection")

        ws = websocket.create_connection(
            self.WS_AGENT_URL,
            header={"Origin": self.HOST},
            timeout=10,
        )
        try:
            sso_host_clean = self.SSO_HOST.replace("http://", "").replace("https://", "")
            names = _sso_names()
            ws.send(f"API?args={names['agent_target'].format(sso_host=sso_host_clean)}{names['agent_query']}")
            token = ws.recv()
        finally:
            ws.close()
        return str(token) if token else ""

    def authenticate(self) -> bool:
        """Complete SSO authentication flow."""
        if self.session is None and requests is not None:
            self.session = requests.Session()

        if self.session is None:
            self._log("[AUTH ERROR] requests.Session() is not initialized!")
            return False

        try:
            self._log("[AUTH] Initializing EDMS session...")
            try:
                self.session.get(
                    f"{self.HOST}{_sso_names()['edms_start_page']}",
                    timeout=15,
                    allow_redirects=True,
                )
            except Exception as e:
                self._log(f"[AUTH ERROR] Cannot connect to EDMS host: {e}")
                logger.debug(traceback.format_exc())
                return False

            self._log("[AUTH] Acquiring SSO Token from local Agent (ws://127.0.0.1:28083/)...")
            try:
                token = self._get_sso_token()
            except Exception as e:
                self._log(
                    f"[AUTH ERROR] Failed to obtain SSO token (Local SSO agent not running on port 28083?): {e}"
                )
                logger.debug(traceback.format_exc())
                return False

            if not token:
                self._log("[AUTH ERROR] SSO agent returned empty token.")
                return False

            self.last_token = token
            self._log("[AUTH] Exchanging Token for authenticated session cookie...")
            sso_url = f"{self.SSO_HOST}{_sso_names()['exchange_path']}"
            params = {
                "url": f"{self.HOST}{_sso_names()['edms_start_page']}",
                "token": token,
            }

            try:
                resp = self.session.get(
                    sso_url, params=params, allow_redirects=True, timeout=15
                )
            except Exception as e:
                self._log(f"[AUTH ERROR] Token exchange request failed: {e}")
                logger.debug(traceback.format_exc())
                return False

            if resp.status_code >= 400:
                self._log(f"[AUTH ERROR] Server returned HTTP {resp.status_code} during token exchange.")
                return False

            if hasattr(self.session, "cookies"):
                self.session_cookies = self.session.cookies.get_dict()

            self.is_authenticated = True
            self._log("[AUTH] EDMS SSO Authentication successful!")
            return True

        except Exception as e:
            self._log(f"[AUTH ERROR] Unhandled exception during SSO: {e}")
            logger.debug(traceback.format_exc())
            return False
