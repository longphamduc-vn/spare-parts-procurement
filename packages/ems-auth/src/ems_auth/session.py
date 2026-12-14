"""One EMS session per service, for calling EMS services as a logged-in user.

Rules (docs/ems-access-plan.md, section 4):

* log in the first time a session is needed, then reuse it for every call;
* log in again only when EMS says the session is gone: the caller passes the ``generation`` it
  used to ``renew``. No keep-alive timer, no fixed lifetime;
* one login at a time: callers that arrive during a login wait for it and share its session;
* after a failed login wait 30 s, then 2 min, then 5 min before the next one. In between,
  callers get ``LoginError("EMS_LOGIN_BACKOFF")`` at once, without a call to SSO or EMS.

Login: local SSO agent -> ssoId -> EMS login service (``SsoClient``, ``ems_login``). Machines
without SSO use the simulated SSO of ems-simulation (same steps), never a typed ssoId.

Blocking and thread-safe: call it from worker threads. Cookies stay in memory; ``status``
never returns them.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from http.cookiejar import Cookie
from typing import Any, cast

import requests

from ems_auth.config import EmsAuthConfig
from ems_auth.ems import EmsUser, ems_login
from ems_auth.errors import LoginError
from ems_auth.sso import SessionFactory, SsoClient

MODES = ("sso",)
BACKOFF_SECONDS: tuple[float, ...] = (30.0, 120.0, 300.0)

Login = Callable[[], tuple[requests.Session, EmsUser]]


@dataclass(frozen=True)
class EmsSessionState:
    """A logged-in session. ``generation`` grows by one with each login."""

    generation: int
    cookies: tuple[Cookie, ...]
    user: EmsUser
    logged_in_at: datetime


def sso_login(config: EmsAuthConfig, session_factory: SessionFactory = requests.Session) -> Login:
    """SSO agent on this machine -> WebSEAL cookies + ssoId -> EMS login service."""

    def login() -> tuple[requests.Session, EmsUser]:
        result = SsoClient(config, session_factory=session_factory).login()
        return result.session, ems_login(result.session, config, result.sso_id)

    return login


class EmsSession:
    def __init__(
        self,
        login: Login,
        *,
        mode: str = "sso",
        backoff: Sequence[float] = BACKOFF_SECONDS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._login = login
        self.mode = mode
        self._backoff = tuple(backoff) or BACKOFF_SECONDS
        self._clock = clock
        self._lock = threading.Lock()
        self._state: EmsSessionState | None = None
        self._generation = 0
        self._failures = 0
        self._retry_at = 0.0
        self._last_error: LoginError | None = None
        self.logins = 0  # successful logins since start

    @classmethod
    def from_config(
        cls, config: EmsAuthConfig, *, mode: str = "sso", **kwargs: Any
    ) -> EmsSession:
        if mode not in MODES:
            raise ValueError(f"EMS session mode must be one of {MODES}, got '{mode}' (the 'dev' "
                             "login was removed: use the simulated SSO of ems-simulation)")
        return cls(sso_login(config), mode=mode, **kwargs)

    def current(self) -> EmsSessionState:
        """The session, logging in when there is none yet."""
        state = self._state
        if state is not None:
            return state
        with self._lock:
            if self._state is not None:  # another caller logged in meanwhile
                return self._state
            return self._login_locked()

    def renew(self, stale_generation: int) -> EmsSessionState:
        """EMS rejected the session ``stale_generation``: log in again, unless another caller
        already did (then its session is returned)."""
        with self._lock:
            if self._state is not None and self._state.generation != stale_generation:
                return self._state
            self._state = None
            return self._login_locked()

    def _login_locked(self) -> EmsSessionState:
        now = self._clock()
        if self._failures and now < self._retry_at:
            last = self._last_error
            raise LoginError(
                "EMS_LOGIN_BACKOFF",
                f"EMS login failed {self._failures} time(s) "
                f"(last: {last.code if last else 'unknown'}); next attempt in "
                f"{round(self._retry_at - now)} s.",
                status_code=503,
                step="backoff",
            )
        try:
            session, user = self._login()
        except LoginError as exc:
            self._failed(exc)
            raise
        except Exception as exc:  # never let an unexpected error skip the backoff
            error = LoginError("EMS_LOGIN_ERROR", f"{type(exc).__name__}: {exc}",
                               status_code=502, step="login")
            self._failed(error)
            raise error from exc
        try:
            # RequestsCookieJar is a CookieJar: iterating it gives the Cookie objects.
            cookies = tuple(cast(Iterable[Cookie], session.cookies))
        finally:
            session.close()
        self._generation += 1
        self._failures = 0
        self._last_error = None
        self.logins += 1
        self._state = EmsSessionState(
            generation=self._generation,
            cookies=cookies,
            user=user,
            logged_in_at=datetime.now(UTC),
        )
        return self._state

    def _failed(self, error: LoginError) -> None:
        self._failures += 1
        wait = self._backoff[min(self._failures, len(self._backoff)) - 1]
        self._retry_at = self._clock() + wait
        self._last_error = error

    def status(self) -> dict[str, Any]:
        """For a status page: no cookie values, no ssoId."""
        state = self._state
        retry_in = max(0.0, self._retry_at - self._clock()) if self._failures else 0.0
        return {
            "mode": self.mode,
            "logged_in": state is not None,
            "logged_in_at": state.logged_in_at.isoformat(timespec="seconds") if state else None,
            "generation": self._generation,
            "logins": self.logins,
            "failures": self._failures,
            "retry_in_seconds": round(retry_in),
            "last_error": self._last_error.code if self._last_error else None,
        }
