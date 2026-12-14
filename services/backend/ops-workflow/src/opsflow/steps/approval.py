"""Approval step: human-in-the-loop gate.

Decisions are **not** taken from run inputs (that would let whoever triggers a
run approve it). They are recorded through
``POST /api/v1/runs/{run_id}/approvals/{step_id}`` and loaded into
``ctx.approvals`` by the scheduler. Without a decision the step reports
``APPROVAL_PENDING`` and the run enters the ``waiting_approval`` state; it is
resumed when a decision is recorded or when the approval timeout elapses.

Configuration (``with``):

* ``assignees`` - list (or comma separated string) of consumer ids allowed to decide
* ``message`` - text shown to approvers
* ``timeout`` - e.g. ``24h``; measured from when the step first started waiting
* ``on_timeout`` - ``reject`` (default) or ``approve``
* ``default_decision`` - ``approve`` to auto-approve (useful for dry runs)
"""

from datetime import UTC, datetime
from typing import Any, ClassVar

from opsflow.core.context import Context
from opsflow.core.models import ErrorInfo, Result
from opsflow.steps.base import Step
from opsflow.steps.registry import register_step

APPROVE_WORDS = frozenset({"approve", "approved", "ok", "yes"})
REJECT_WORDS = frozenset({"reject", "rejected", "no", "deny", "denied"})


def _parse_duration(value: Any, default: float) -> float:
    from opsflow.core.executor import parse_duration_seconds

    if value is None:
        return default
    return parse_duration_seconds(value)


def _approved(assignees: list[str], by: str, comment: str, decided_at: str | None = None) -> Result:
    return Result(
        ok=True,
        data={
            "status": "approved",
            "assignees": assignees,
            "approved_by": by,
            "comment": comment,
            "decided_at": decided_at or datetime.now(UTC).isoformat(),
        },
    )


def _rejected(code: str, message: str) -> Result:
    return Result(
        ok=False,
        error=ErrorInfo(kind="business", code=code, message=message, retryable=False),
    )


@register_step("approval")
class ApprovalStep(Step):
    """Workflow step requiring human-in-the-loop sign-off."""

    type: ClassVar[str] = "approval"

    async def execute(self, config: dict[str, Any], ctx: Context) -> Result:
        """Evaluate the recorded decision, timeout policy or pending state."""
        assignees = config.get("assignees", [])
        if isinstance(assignees, str):
            assignees = [a.strip() for a in assignees.split(",") if a.strip()]
        message = str(config.get("message", "Approval required"))
        on_timeout = str(config.get("on_timeout", "reject")).lower()
        step_id = str(config.get("_step_id", ""))

        decision_info = ctx.approvals.get(step_id) if step_id else None
        if decision_info:
            decision = str(decision_info.get("decision", "")).lower()
            decided_by = str(decision_info.get("by", "unknown"))
            comment = str(decision_info.get("comment", ""))
            if decision in APPROVE_WORDS:
                return _approved(assignees, decided_by, comment, decision_info.get("decided_at"))
            return _rejected("APPROVAL_REJECTED", f"Approval rejected by {decided_by}: {comment}")

        if str(config.get("default_decision", "")).lower() == "approve":
            return _approved(assignees, "default_policy", message)

        # Timeout handling: measured from the first time this step started waiting.
        timeout_sec = _parse_duration(config.get("timeout"), 24 * 3600.0)
        requested_at = config.get("_requested_at")
        if requested_at:
            try:
                started = datetime.fromisoformat(str(requested_at))
                if started.tzinfo is None:
                    started = started.replace(tzinfo=UTC)
                elapsed = (datetime.now(UTC) - started).total_seconds()
            except ValueError:
                elapsed = 0.0
            if elapsed >= timeout_sec:
                if on_timeout == "approve":
                    return _approved(assignees, "timeout_policy", f"Auto-approved after {elapsed:.0f}s")
                return _rejected(
                    "APPROVAL_TIMEOUT",
                    f"Approval timed out after {elapsed:.0f}s (policy: {on_timeout})",
                )

        return Result(
            ok=False,
            error=ErrorInfo(
                kind="business",
                code="APPROVAL_PENDING",
                message=f"Approval pending for assignees: {assignees}. {message}",
                retryable=False,
            ),
            meta={
                "waiting_approval": True,
                "assignees": assignees,
                "message": message,
                "timeout_sec": timeout_sec,
                "on_timeout": on_timeout,
            },
        )
