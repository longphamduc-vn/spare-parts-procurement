"""One JSON line per call to an outside system (EMS through the Nexacro connector).

Written to ``<EXTERNAL_CALL_LOG_DIR>/opsflow-calls.log`` (5 MB x 10 files), to count how often
each system is called (see docs/ems-access-plan.md, section 5). Same line format as
procurement-api's ``procurement-api-calls.log``. A line never holds cookies, credentials or
request data. ``scripts/external_calls_report.py`` (repository root) sums the lines up.

The EMS login (``auth: {type: ems}``) is made by ems-auth (SSO agent, start page, token exchange,
common.login.login), which reports its calls through ``ems_auth.calls``: ``configure`` plugs ``record`` in.

Off unless EXTERNAL_CALL_LOG_DIR is set: ``opsflow api`` / ``opsflow run`` set it to
OPSFLOW_LOG_DIR when it is missing, tests leave it off.
"""

from __future__ import annotations

import json
import logging
import os
import time
from datetime import UTC, datetime
from logging.handlers import RotatingFileHandler
from pathlib import Path

SERVICE = "ops-workflow"
FILE_NAME = "opsflow-calls.log"
ENV_DIR = "EXTERNAL_CALL_LOG_DIR"

_logger = logging.getLogger("opsflow.external_calls")
_logger.propagate = False


def configure(log_dir: str | Path | None) -> Path | None:
    """Write the call log under ``log_dir`` (created if needed); None or "" turns it off."""
    for handler in list(_logger.handlers):
        _logger.removeHandler(handler)
        handler.close()
    _plug_into_ems_auth(bool(log_dir))
    if not log_dir:
        return None
    path = Path(log_dir) / FILE_NAME
    path.parent.mkdir(parents=True, exist_ok=True)
    handler = RotatingFileHandler(path, maxBytes=5 * 1024 * 1024, backupCount=10, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(message)s"))
    _logger.addHandler(handler)
    _logger.setLevel(logging.INFO)
    return path


def _plug_into_ems_auth(on: bool) -> None:
    try:
        from ems_auth import calls
    except ImportError:  # the engine runs without ems-auth (no "ems" login then)
        return
    calls.set_recorder(record if on else None)


def configure_from_env() -> Path | None:
    return configure(os.getenv(ENV_DIR, "").strip() or None)


def started() -> float:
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
    """Log one call. ``since`` is ``started()`` taken before the call. The purpose is the
    workflow being run (``workflow:<name>``), else ``other``."""
    if not _logger.handlers:
        return
    from opsflow.core.logger import current_run

    name, run_id = current_run()
    line = {
        "at": datetime.now(UTC).isoformat(timespec="milliseconds"),
        "service": SERVICE,
        "system": system,
        "step": step,
        "purpose": f"workflow:{name}" if name else "other",
        "run": run_id,
        "ok": ok,
        "status": status,
        "error": error,
        "http_requests": http_requests,
        "ms": round((time.perf_counter() - since) * 1000),
    }
    _logger.info(json.dumps(line, ensure_ascii=False))
