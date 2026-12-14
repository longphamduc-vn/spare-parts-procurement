"""Who asked for a workflow run, and by doing what: sent to ops-workflow with every run.

The logged-in user's request sets it (``api.auth.get_current_user``): the user, the action (the
route's summary, e.g. "Look up items in EMS") and the web screen (``X-Screen`` header). Jobs
started by that request (``asyncio.create_task`` copies the context) keep it; jobs of the server
itself set their own action (``item_daily``). OpsFlow Portal shows it on each run.

Only who and what: never a token or a cookie.
"""

from __future__ import annotations

from contextvars import ContextVar
from dataclasses import asdict, dataclass

_MAX = 200


@dataclass(frozen=True)
class RunContext:
    actor_id: str = ""  # ssoId
    actor_name: str = ""  # "VH900039 Nguyen Van An"
    action: str = ""
    screen: str = ""

    def as_payload(self) -> dict[str, str]:
        return {k: v[:_MAX] for k, v in asdict(self).items() if v}


_current: ContextVar[RunContext | None] = ContextVar("procurement_run_context", default=None)


def set_context(context: RunContext) -> None:
    _current.set(context)


def current() -> RunContext | None:
    return _current.get()


def payload() -> dict[str, str] | None:
    """The ``context`` of a run request to ops-workflow, or None."""
    ctx = _current.get()
    data = ctx.as_payload() if ctx else {}
    return data or None
