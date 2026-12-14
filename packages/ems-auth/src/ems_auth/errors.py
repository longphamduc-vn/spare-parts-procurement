"""Login errors. Each has a stable ``code`` that the caller (and procurement-web) reacts to."""

from __future__ import annotations

# Codes meaning "the user must log in to SSO on this machine first"; the web retries them.
SSO_LOGIN_REQUIRED_CODES = frozenset({"SSO_AGENT_UNAVAILABLE", "SSO_NOT_LOGGED_IN"})


class LoginError(Exception):
    """A step of the login flow failed. ``step`` names it for the UI and the diagnostic;
    ``status_code`` is the HTTP status a service should answer with."""

    def __init__(self, code: str, detail: str, *, status_code: int, step: str) -> None:
        super().__init__(detail)
        self.code = code
        self.detail = detail
        self.status_code = status_code
        self.step = step
