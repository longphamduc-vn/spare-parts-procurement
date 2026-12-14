"""Step execution engine with retry, timeout, and condition handling."""

import asyncio
import random
import re
import time
from collections.abc import Callable
from typing import Any

from opsflow.core.context import Context
from opsflow.core.logger import dev_log_step_finish, dev_log_step_start
from opsflow.core.models import (
    ErrorInfo,
    Result,
    RetryConfig,
    StepConfig,
    StepDefaults,
)
from opsflow.steps.base import Step
from opsflow.steps.registry import create_step

DURATION_REGEX = re.compile(r"^(\d+(?:\.\d+)?)\s*(ms|s|m|h)?$")


def parse_duration_seconds(duration: str | int | float | None) -> float:
    """Parse duration string like '30s', '500ms', '2m', '1h' into floating seconds."""
    if duration is None:
        return 30.0
    if isinstance(duration, (int, float)):
        return float(duration)

    match = DURATION_REGEX.match(duration.strip())
    if not match:
        return 30.0

    val = float(match.group(1))
    unit = match.group(2) or "s"

    if unit == "ms":
        return val / 1000.0
    elif unit == "s":
        return val
    elif unit == "m":
        return val * 60.0
    elif unit == "h":
        return val * 3600.0
    return val


def calculate_backoff_delay(
    attempt: int,
    base_delay_sec: float,
    strategy: str = "exponential",
    max_cap_sec: float = 60.0,
) -> float:
    """Calculate retry delay with exponential/fixed backoff and ±10% jitter."""
    if strategy == "fixed":
        delay = base_delay_sec
    else:
        delay = base_delay_sec * (2 ** (attempt - 1))

    delay = min(delay, max_cap_sec)
    jitter_factor = random.uniform(0.9, 1.1)
    return delay * jitter_factor


def _retryable(result: Result, policy: RetryConfig) -> bool:
    err = result.error
    return bool(err and err.retryable and err.kind in policy.on)


class StepExecutor:
    """Executes an individual step evaluating conditions, timeouts, and retry policies."""

    def __init__(
        self,
        step_config: StepConfig,
        defaults: StepDefaults | None = None,
        step_factory: Callable[[str], Step] | None = None,
    ) -> None:
        self.step_config = step_config
        self.defaults = defaults or StepDefaults()
        self.step_factory = step_factory or create_step

    def should_run(self, ctx: Context) -> tuple[bool, str | None]:
        """Check run_if dependency condition and if data condition."""
        # 1. Evaluate run_if
        run_if = self.step_config.run_if
        dep_statuses = [ctx.step_statuses.get(dep, "pending") for dep in self.step_config.needs]

        if run_if == "all_success":
            if any(status != "success" for status in dep_statuses):
                return False, f"run_if 'all_success' not met. Dependency statuses: {dep_statuses}"
        elif run_if == "all_success_or_skipped":
            if any(status not in ("success", "skipped") for status in dep_statuses):
                return False, f"run_if 'all_success_or_skipped' not met. Statuses: {dep_statuses}"
        elif run_if == "failure":
            if not any(status == "failed" for status in dep_statuses):
                return False, "run_if 'failure' not met (no dependencies failed)"

        # 2. Evaluate 'if' condition on data
        if self.step_config.if_cond:
            try:
                cond_result = ctx.evaluate_condition(self.step_config.if_cond)
                if not cond_result:
                    return False, f"if condition '{self.step_config.if_cond}' evaluated to False"
            except Exception as exc:
                return False, f"if condition evaluation error: {exc}"

        return True, None

    async def execute(self, ctx: Context) -> Result:
        """Execute the step lifecycle, recording statuses and outputs."""
        cfg = self.step_config
        should_execute, skip_reason = self.should_run(ctx)
        if not should_execute:
            ctx.record_step_status(cfg.id, "skipped")
            dev_log_step_finish(cfg.id, cfg.type, "skipped", 0)
            return Result(ok=True, data=None, meta={"skipped": True, "reason": skip_reason})

        ctx.record_step_status(cfg.id, "running")
        dev_log_step_start(cfg.id, cfg.type, cfg.with_params)

        timeout_sec = parse_duration_seconds(cfg.timeout or self.defaults.timeout)
        retry_policy = cfg.retry or self.defaults.retry or RetryConfig()
        max_attempts = retry_policy.max_attempts if cfg.idempotent else 1
        base_delay_sec = parse_duration_seconds(retry_policy.delay)
        step_runner = self.step_factory(cfg.type)

        start_time = time.monotonic()
        attempt = 0
        while True:
            attempt += 1
            result = await self._attempt(step_runner, ctx, timeout_sec, attempt)
            if result.ok or not _retryable(result, retry_policy) or attempt >= max_attempts:
                break
            await asyncio.sleep(calculate_backoff_delay(attempt, base_delay_sec, strategy=retry_policy.backoff))

        elapsed_ms = int((time.monotonic() - start_time) * 1000)
        result.meta.update({"attempts": attempt, "latency_ms": elapsed_ms})
        self._record_outcome(result, ctx, elapsed_ms)
        return result

    def _params_for_attempt(self, ctx: Context) -> dict[str, Any]:
        """The step's ``with`` parameters, interpolated at execution time."""
        cfg = self.step_config
        if cfg.type == "foreach":
            # The nested 'step' stays un-interpolated: ForeachStep evaluates it per item.
            params = {k: v if k == "step" else ctx.interpolate(v) for k, v in cfg.with_params.items()}
        else:
            params = ctx.interpolate(cfg.with_params)
        if cfg.type in ("approval", "foreach"):
            params = dict(params)
            params["_step_id"] = cfg.id
        if cfg.type == "approval":
            requested = ctx.resources.get("approval_requested_at", {}).get(cfg.id)
            if requested:
                params["_requested_at"] = requested
        return params

    async def _attempt(self, step_runner: Step, ctx: Context, timeout_sec: float, attempt: int) -> Result:
        """One run of the step; a timeout or an exception becomes a failed Result."""
        params = self._params_for_attempt(ctx)
        try:
            return await asyncio.wait_for(step_runner.execute(params, ctx), timeout=timeout_sec)
        except TimeoutError:
            error = ErrorInfo(
                kind="timeout",
                code="TIMEOUT",
                message=f"Step '{self.step_config.id}' timed out after {timeout_sec}s",
                retryable=True,
            )
        except Exception as exc:
            error = ErrorInfo(kind="internal", code=exc.__class__.__name__, message=str(exc), retryable=False)
        return Result(ok=False, error=error, meta={"attempt": attempt})

    def _record_outcome(self, result: Result, ctx: Context, elapsed_ms: int) -> None:
        """Status, outputs and the dev log line of the finished step."""
        cfg = self.step_config
        if result.ok:
            ctx.record_step_status(cfg.id, "success")
            outputs = self._extract_outputs(result.data, ctx)
            ctx.record_step_output(cfg.id, outputs)
            result.data = outputs
            dev_log_step_finish(cfg.id, cfg.type, "success", elapsed_ms, outputs)
        elif result.error is not None and result.error.code == "APPROVAL_PENDING":
            ctx.record_step_status(cfg.id, "waiting_approval")
            dev_log_step_finish(cfg.id, cfg.type, "waiting_approval", elapsed_ms)
        else:
            ctx.record_step_status(cfg.id, "failed")
            dev_log_step_finish(cfg.id, cfg.type, "failed", elapsed_ms, result.error)

    def _extract_outputs(self, data: Any, ctx: Context) -> Any:
        """Process step outputs declaration against returned data."""
        if not self.step_config.outputs:
            return data

        extracted: dict[str, Any] = {}
        for out_name, out_spec in self.step_config.outputs.items():
            if isinstance(out_spec, str) and out_spec.startswith("$."):
                prop = out_spec[2:]
                if isinstance(data, dict):
                    extracted[out_name] = data.get(prop)
                else:
                    extracted[out_name] = data
            else:
                extracted[out_name] = ctx.interpolate(out_spec)
        return extracted
