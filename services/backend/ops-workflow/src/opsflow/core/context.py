"""Execution context for workflow runs and steps."""

from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from typing import Any

from opsflow.core.expression import ExpressionEvaluator


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


@dataclass(eq=False)
class Context:
    """Carries workflow runtime state, inputs, outputs, and variable interpolation."""

    run_id: str
    inputs: dict[str, Any] = field(default_factory=dict)
    env: dict[str, str] = field(default_factory=dict)
    step_outputs: dict[str, Any] = field(default_factory=dict)
    step_statuses: dict[str, str] = field(default_factory=dict)
    item: Any = None
    started_at: str = field(default_factory=_now_iso)
    connectors: dict[str, Any] = field(default_factory=dict)
    #: Human decisions for approval steps, keyed by step id (loaded from the store).
    approvals: dict[str, dict[str, Any]] = field(default_factory=dict)
    #: Shared runtime services available to steps (e.g. "read_models").
    resources: dict[str, Any] = field(default_factory=dict)

    @property
    def _evaluator(self) -> ExpressionEvaluator:
        """Create a fresh evaluator bound to current live context state."""
        return ExpressionEvaluator(
            inputs=self.inputs,
            env=self.env,
            step_outputs=self.step_outputs,
            item=self.item,
            run_id=self.run_id,
            started_at=self.started_at,
        )

    def interpolate(self, val: Any) -> Any:
        """Interpolate ${...} expressions against the current context."""
        return self._evaluator.interpolate(val)

    def evaluate_condition(self, condition: str) -> bool:
        """Evaluate a boolean condition string against current context state."""
        return self._evaluator.evaluate_condition(condition)

    def record_step_status(self, step_id: str, status: str) -> None:
        """Update the execution status of a step."""
        self.step_statuses[step_id] = status

    def record_step_output(self, step_id: str, outputs: Any) -> None:
        """Record the output data of a completed step."""
        self.step_outputs[step_id] = outputs

    def with_item(self, item: Any) -> "Context":
        """Create a child context bound to a foreach loop item."""
        return replace(self, item=item)
