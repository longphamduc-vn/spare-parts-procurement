"""Assert step: stops the run when a condition is false.

```yaml
- id: check_criteria
  type: assert
  with:
    that: "len(inputs.employee_no.strip('% ')) >= 3"   # same syntax as a step's `if`
    message: Give an employee number (3+ characters).
```

A false (or broken) condition fails the step with ``validation / ASSERTION_FAILED``, so the steps
after it do not run (e.g. no EMS call with an empty search).
"""

from typing import Any, ClassVar

from opsflow.core.context import Context
from opsflow.core.models import ErrorInfo, Result
from opsflow.steps.base import Step
from opsflow.steps.registry import register_step


@register_step("assert")
class AssertStep(Step):
    type: ClassVar[str] = "assert"

    async def execute(self, config: dict[str, Any], ctx: Context) -> Result:
        condition = str(config.get("that") or "").strip()
        message = str(config.get("message") or f"Assertion failed: {condition}")
        if not condition:
            return self._fail("assert needs a condition ('that')")
        try:
            holds = ctx.evaluate_condition(condition)
        except Exception as exc:
            return self._fail(f"{message} (condition could not be evaluated: {exc})")
        if not holds:
            return self._fail(message)
        return Result(ok=True, data={"condition": condition, "holds": True})

    @staticmethod
    def _fail(message: str) -> Result:
        return Result(
            ok=False,
            error=ErrorInfo(kind="validation", code="ASSERTION_FAILED", message=message,
                            retryable=False),
        )
