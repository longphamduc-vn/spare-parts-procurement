"""Hook for logging every call to an outside system (SSO agent, SSO server, EMS).

The library calls ``record`` once per call; a service plugs in its own call log with
``set_recorder`` (procurement-api: logs/procurement-api-calls.log). Without one nothing is
logged. A record never holds tokens, cookies, ssoIds or URL queries.
"""

from __future__ import annotations

import time
from typing import Protocol


class Recorder(Protocol):
    def __call__(
        self,
        system: str,
        step: str,
        *,
        ok: bool,
        since: float,
        status: int | None = None,
        error: str | None = None,
        http_requests: int = 1,
    ) -> None: ...


def _nothing(
    system: str,
    step: str,
    *,
    ok: bool,
    since: float,
    status: int | None = None,
    error: str | None = None,
    http_requests: int = 1,
) -> None:
    return None


_recorder: Recorder = _nothing


def set_recorder(recorder: Recorder | None) -> None:
    """Log calls with ``recorder`` (None: stop logging)."""
    global _recorder
    _recorder = recorder or _nothing


def started() -> float:
    """Take before a call; pass as ``since``."""
    return time.perf_counter()


def record(
    system: str,
    step: str,
    *,
    ok: bool,
    since: float,
    status: int | None = None,
    error: str | None = None,
    http_requests: int = 1,
) -> None:
    _recorder(system, step, ok=ok, since=since, status=status, error=error,
              http_requests=http_requests)
