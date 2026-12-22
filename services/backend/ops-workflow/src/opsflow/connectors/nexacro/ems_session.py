"""The EMS session of this service, shared by every workflow run (connector ``auth: {type: ems}``).

Connectors are built for each run, the session is not: one ``ems_auth.EmsSession`` per EMS base
URL for the whole process, so a run reuses the session of the previous one and EMS / SSO are
called only when the session is missing or rejected (docs/ems-access-plan.md, section 4). The
same object also caps the number of requests sent to that EMS at once, across runs.

Environment (read on first use):

* Login is always through SSO: the SSO agent on this PC, or the simulated SSO of ems-simulation
  (EMS and SSO settings pointing at it). When ``OPSFLOW_ENV=production``, EMS and SSO settings that point at the
  simulator are refused.
* ``OPSFLOW_EMS_MAX_CONCURRENT``: requests to one EMS at once (default 3).
* SSO: ``EDMS_HOST``, ``EDMS_SSO_HOST``, ``EDMS_WS_AGENT_URL``, and the ssoId source
  ``OPSFLOW_EMS_SSOID_SOURCE`` (default ``PROCUREMENT_API_SSO_SSOID_SOURCE``, else the EMS
  start page of the endpoint map, ``EMS_ENDPOINTS_FILE``), as procurement-api.
"""

from __future__ import annotations

import asyncio
import os
import threading
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:  # ems-auth is imported on first use: the engine runs without it
    from ems_auth import EmsSession, EmsSessionState

DEFAULT_MAX_CONCURRENT = 3
INSTALL_HINT = "pip install -e packages/ems-auth (repository root) in ops-workflow's venv"


def _env(*names: str) -> str:
    for name in names:
        value = os.getenv(name, "").strip()
        if value:
            return value
    return ""


class SharedEmsSession:
    """Async face of an ``EmsSession``: logins run in a worker thread."""

    def __init__(self, base_url: str, session: EmsSession, max_concurrent: int) -> None:
        self.base_url = base_url
        self.session = session
        self.max_concurrent = max(1, max_concurrent)
        self._limits: dict[int, asyncio.Semaphore] = {}

    async def current(self) -> EmsSessionState:
        return await asyncio.to_thread(self.session.current)

    async def renew(self, stale_generation: int) -> EmsSessionState:
        return await asyncio.to_thread(self.session.renew, stale_generation)

    def limit(self) -> asyncio.Semaphore:
        """Requests to this EMS at once, for the running event loop (tests run several)."""
        loop = id(asyncio.get_running_loop())
        semaphore = self._limits.get(loop)
        if semaphore is None:
            semaphore = self._limits[loop] = asyncio.Semaphore(self.max_concurrent)
        return semaphore

    def status(self) -> dict[str, Any]:
        return {"ems_base_url": self.base_url, "max_concurrent": self.max_concurrent,
                **self.session.status()}


_sessions: dict[str, SharedEmsSession] = {}
_lock = threading.Lock()


def _build(base_url: str) -> SharedEmsSession:
    try:
        from ems_auth import EmsAuthConfig, EmsSession
    except ImportError as exc:  # pragma: no cover - depends on the venv
        raise RuntimeError(f"Connector auth 'ems' needs the ems-auth package: {INSTALL_HINT}") from exc

    d = EmsAuthConfig()
    config = EmsAuthConfig(
        ems_base_url=base_url,
        ems_login_path=_env("OPSFLOW_EMS_LOGIN_PATH", "PROCUREMENT_API_EMS_LOGIN_PATH")
        or d.ems_login_path,
        edms_host=(_env("EDMS_HOST") or d.edms_host).rstrip("/"),
        sso_host=(_env("EDMS_SSO_HOST") or d.sso_host).rstrip("/"),
        sso_agent_url=_env("EDMS_WS_AGENT_URL") or d.sso_agent_url,
        ssoid_source=_env("OPSFLOW_EMS_SSOID_SOURCE", "PROCUREMENT_API_SSO_SSOID_SOURCE")
        or d.ssoid_source,
    )
    from ems_auth import simulator_hosts

    # The engine always logs in through SSO; PROCUREMENT_API_AUTH_MODE is how web users log in
    # ("sso,windows" there must not stop every EMS workflow).
    if (_env("OPSFLOW_EMS_AUTH_MODE") or "sso").lower() != "sso":
        raise RuntimeError("OPSFLOW_EMS_AUTH_MODE: only SSO login remains (the 'dev' login was "
                           "removed). Without the real SSO, point the EMS and SSO settings at ems-simulation.")
    if _env("OPSFLOW_ENV", "ENGINE_ENV").lower() == "production" and (sim := simulator_hosts(config)):
        raise RuntimeError(f"{', '.join(sim)} point at ems-simulation: not allowed when "
                           "OPSFLOW_ENV=production (real EMS and SSO only).")
    try:
        max_concurrent = int(_env("OPSFLOW_EMS_MAX_CONCURRENT") or DEFAULT_MAX_CONCURRENT)
    except ValueError:
        max_concurrent = DEFAULT_MAX_CONCURRENT
    session = EmsSession.from_config(config)
    return SharedEmsSession(base_url, session, max_concurrent)


def get_ems_session(base_url: str) -> SharedEmsSession:
    """The process-wide session for the EMS at ``base_url`` (made on first use)."""
    key = base_url.rstrip("/")
    with _lock:
        shared = _sessions.get(key)
        if shared is None:
            shared = _sessions[key] = _build(key)
        return shared


def set_ems_session(base_url: str, shared: SharedEmsSession | None) -> None:
    """Use ``shared`` for ``base_url`` (tests); None forgets it."""
    with _lock:
        if shared is None:
            _sessions.pop(base_url.rstrip("/"), None)
        else:
            _sessions[base_url.rstrip("/")] = shared


def reset_ems_sessions() -> None:
    with _lock:
        _sessions.clear()


def ems_sessions() -> list[SharedEmsSession]:
    with _lock:
        return list(_sessions.values())
