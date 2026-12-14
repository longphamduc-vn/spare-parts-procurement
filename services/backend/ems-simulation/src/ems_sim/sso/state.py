"""State of the simulated SSO: who is logged in, the agent's tokens and the session cookies.

The real SSO (packages/ems-auth/src/ems_auth/sso.py) works in four steps; the simulator answers
each of them the same way:

1. the start page (``/ems/start``) without a session is the SSO login page (``sso-login.form``),
2. the SSO agent on the PC (WebSocket) gives a one-time token, or ``LOGOUT`` when nobody is logged in,
3. ``/sso/exchange?url=&token=`` exchanges the token for the session cookie and redirects,
4. ``/ems/start`` with that cookie hands the ssoId to the app:
   ``application.addVariable("gv_SsoId", "<hex>")``, sent as is to ``common.login.login``.

The real ssoId on that page is encrypted (32 hex). The simulator uses the user name in hex,
padded with zeros to 32 digits: ``common.login.login`` turns it back into the user name.
Kept in memory: a restart logs every session out (the logged-in user comes back from settings).
"""

from __future__ import annotations

import secrets
import time
from dataclasses import dataclass, field

# Name of the session cookie (WebSEAL's).
SESSION_COOKIE = "PD-S-SESSION-ID"
# A token from the agent is exchanged at once; an old one is refused.
TOKEN_TTL_SECONDS = 120
SSOID_MIN_HEX = 32


def encode_sso_id(username: str) -> str:
    """The ssoId as the EMS start page shows it: hex of the user name, at least 32 digits."""
    value = username.encode("utf-8").hex()
    return value + "0" * max(0, SSOID_MIN_HEX - len(value))


def decode_sso_id(value: str) -> str | None:
    """User name of an encoded ssoId, or None when ``value`` is not one."""
    v = value.strip()
    if len(v) < SSOID_MIN_HEX or len(v) % 2:
        return None
    try:
        raw = bytes.fromhex(v).rstrip(b"\0")
        name = raw.decode("utf-8")
    except ValueError:
        return None
    return name if name and name.isprintable() else None


@dataclass
class SsoState:
    """Who is logged in to SSO on the simulated PC, and what was handed out."""

    user: str | None = None
    tokens: dict[str, tuple[str, float]] = field(default_factory=dict)
    sessions: dict[str, str] = field(default_factory=dict)

    def login(self, username: str) -> None:
        self.user = username.strip() or None

    def logout(self) -> None:
        """Log out of SSO: no more tokens, and every session cookie stops working."""
        self.user = None
        self.tokens.clear()
        self.sessions.clear()

    def issue_token(self) -> str | None:
        """Agent: a one-time token for the logged-in user, None when nobody is logged in."""
        if not self.user:
            return None
        now = time.monotonic()
        self.tokens = {t: v for t, v in self.tokens.items() if now - v[1] < TOKEN_TTL_SECONDS}
        token = secrets.token_hex(24)
        self.tokens[token] = (self.user, now)
        return token

    def exchange(self, token: str) -> str | None:
        """Token exchange: a new session id for a valid token (used once), else None."""
        entry = self.tokens.pop(token, None)
        if entry is None or time.monotonic() - entry[1] >= TOKEN_TTL_SECONDS:
            return None
        session_id = secrets.token_hex(16)
        self.sessions[session_id] = entry[0]
        return session_id

    def user_of(self, session_id: str | None) -> str | None:
        return self.sessions.get(session_id or "")


sso_state = SsoState()
