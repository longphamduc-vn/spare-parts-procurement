"""Faults set by hand from the demo page: make one API (or every API) slow, failing or empty.

Kept in memory: a restart clears them. ``"*"`` stands for every API.

* ``delay``  - answer normally, ``delay_ms`` later.
* ``error``  - EMS business error (HTTP 200, ``errorCode=-1``, ``message``).
* ``empty``  - success with no rows.
* ``down``   - EMS unavailable (HTTP 503).
``delay_ms`` also applies before ``error``, ``empty`` and ``down``.
"""

from __future__ import annotations

from pydantic import BaseModel, Field

ALL_APIS = "*"
MODES = ("delay", "error", "empty", "down")


class Fault(BaseModel):
    mode: str = Field(pattern="^(delay|error|empty|down)$")
    delay_ms: int = Field(default=0, ge=0, le=120_000)
    message: str = "EMS error (simulated)"


faults: dict[str, Fault] = {}


def fault_for(api_id: str) -> Fault | None:
    return faults.get(api_id) or faults.get(ALL_APIS)
