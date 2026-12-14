"""One JSON line per call to an outside system (SSO agent, SSO server, EMS).

Written to ``<EXTERNAL_CALL_LOG_DIR>/procurement-api-calls.log`` (5 MB x 10 files), to count
how often each system is called (see docs/ems-access-plan.md, section 5). A line never holds
tokens, cookies, ssoIds, user names or URL queries. ``scripts/external_calls_report.py`` sums
the lines up.

The calls are made by ems-auth (SSO agent, start page, token exchange, common.login.login), which reports them
through ``ems_auth.calls``: ``configure`` plugs ``record`` in.

Thread-safe: the login flow runs in worker threads. ``purpose`` (user_login, diagnose, ...) is a
context variable, so asyncio.to_thread passes it on.
"""

from __future__ import annotations

import contextvars
import json
import logging
import time
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from logging.handlers import RotatingFileHandler
from pathlib import Path

from ems_auth import calls

SERVICE = "procurement-api"
FILE_NAME = f"{SERVICE}-calls.log"

_logger = logging.getLogger("procurement_api.external_calls")
_logger.propagate = False
_purpose: contextvars.ContextVar[str] = contextvars.ContextVar("call_purpose", default="")


def configure(log_dir: str | Path | None) -> Path | None:
    """Write the call log under ``log_dir`` (created if needed); None or "" turns it off."""
    for handler in list(_logger.handlers):
        _logger.removeHandler(handler)
        handler.close()
    if not log_dir:
        calls.set_recorder(None)
        return None
    path = Path(log_dir) / FILE_NAME
    path.parent.mkdir(parents=True, exist_ok=True)
    handler = RotatingFileHandler(path, maxBytes=5 * 1024 * 1024, backupCount=10, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(message)s"))
    _logger.addHandler(handler)
    _logger.setLevel(logging.INFO)
    # The SSO / EMS login of ems-auth logs its calls here.
    calls.set_recorder(record)
    return path


@contextmanager
def purpose(name: str) -> Iterator[None]:
    """Calls made inside are logged with this purpose."""
    token = _purpose.set(name)
    try:
        yield
    finally:
        _purpose.reset(token)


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
    """Log one call. ``since`` is ``ems_auth.calls.started()`` taken before the call."""
    if not _logger.handlers:
        return
    line = {
        "at": datetime.now(UTC).isoformat(timespec="milliseconds"),
        "service": SERVICE,
        "system": system,
        "step": step,
        "purpose": _purpose.get() or "other",
        "ok": ok,
        "status": status,
        "error": error,
        "http_requests": http_requests,
        "ms": round((time.perf_counter() - since) * 1000),
    }
    _logger.info(json.dumps(line, ensure_ascii=False))
