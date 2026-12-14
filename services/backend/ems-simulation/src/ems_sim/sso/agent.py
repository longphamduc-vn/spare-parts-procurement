"""Simulated SSO agent: the WebSocket the real SSO program opens on the user's PC (port 28083).

Asked ``API?args=<scheme>://<sso host>/GETTOKEN?...`` it answers a one-time token for the user logged
in to the simulated SSO, or ``LOGOUT`` when nobody is. Started with the simulator on
``EMS_SIM_SSO_AGENT_PORT`` (28084 by default, so it never takes the real agent's port).
"""

from __future__ import annotations

import logging

from websockets.asyncio.server import Server, ServerConnection, serve
from websockets.http11 import Request

from ems_sim.sso.state import SsoState, sso_state

logger = logging.getLogger(__name__)


def answer(message: str, state: SsoState) -> str:
    """The agent's reply to one request."""
    if "GETTOKEN" not in message.upper():
        return ""
    return state.issue_token() or "LOGOUT"


async def start_agent(host: str, port: int, state: SsoState = sso_state) -> Server:
    """Start the agent; port 0 picks a free port (tests)."""

    async def handler(ws: ServerConnection) -> None:
        async for message in ws:
            text = message.decode("utf-8", errors="replace") if isinstance(message, bytes) else message
            reply = answer(text, state)
            logger.info("SSO agent: %s", "token" if reply not in ("", "LOGOUT") else reply or "?")
            await ws.send(reply)

    def one_origin(_conn: ServerConnection, request: Request) -> None:
        # websocket-client (ems-auth) sends its own Origin besides the one asked for; the real
        # agent takes it, websockets refuses two values: keep the last (the asked one).
        origins = request.headers.get_all("Origin")
        if len(origins) > 1:
            del request.headers["Origin"]
            request.headers["Origin"] = origins[-1]

    server = await serve(handler, host, port, process_request=one_origin)
    logger.info("Simulated SSO agent on ws://%s:%s/", host, port)
    return server
