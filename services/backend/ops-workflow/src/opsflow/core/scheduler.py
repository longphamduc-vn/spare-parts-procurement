"""Parallel DAG workflow scheduler with persistence, cancellation and crash-resume support."""

import asyncio
import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from opsflow.core.context import Context
from opsflow.core.dag import DAG
from opsflow.core.executor import StepExecutor
from opsflow.core.logger import dev_log_workflow_finish, dev_log_workflow_start
from opsflow.core.models import PublishConfig, Result, StepConfig, WorkflowDefinition
from opsflow.metrics import GLOBAL_METRICS
from opsflow.steps.base import Step
from opsflow.steps.registry import create_step
from opsflow.store.repository import RunRepository

logger = logging.getLogger(__name__)

# Final statuses returned by WorkflowScheduler.run()
RUN_SUCCESS = "success"
RUN_FAILED = "failed"
RUN_CANCELLED = "cancelled"
RUN_WAITING_APPROVAL = "waiting_approval"


def build_connectors(workflow: WorkflowDefinition) -> dict[str, Any]:
    """Instantiate the connectors declared by a workflow.

    ``${VAR}`` / ``${VAR:-default}`` placeholders in connector configuration are
    expanded from the process environment so deployments can point workflows at
    different EMS endpoints without editing YAML.
    """
    from opsflow.connectors.registry import create_connector
    from opsflow.core.logger import _write_file_log
    from opsflow.settings import expand_env_placeholders

    connectors: dict[str, Any] = {}
    for conn_name, conn_cfg in workflow.connectors.items():
        try:
            cfg_dict = expand_env_placeholders(conn_cfg.model_dump())
            c_type = cfg_dict.pop("type", "http")
            connectors[conn_name] = create_connector(c_type, name=conn_name, config=cfg_dict)
        except Exception as exc:
            _write_file_log(
                "ERROR",
                "CONNECTOR: INIT",
                f"Failed to initialize connector '{conn_name}': {exc}",
            )
    return connectors


async def close_connectors(connectors: dict[str, Any]) -> None:
    """Close connectors, ignoring individual failures."""
    for conn in connectors.values():
        close = getattr(conn, "close", None)
        if close is None:
            continue
        try:
            await close()
        except Exception:
            logger.warning("Closing connector %s failed", type(conn).__name__, exc_info=True)


@dataclass
class _RunState:
    """Where each step of a run stands while the scheduler works."""

    semaphore: asyncio.Semaphore
    strategy: str
    completed: set[str] = field(default_factory=set)
    failed: set[str] = field(default_factory=set)
    waiting: set[str] = field(default_factory=set)
    running: dict[str, asyncio.Task[Result]] = field(default_factory=dict)

    def finished_count(self) -> int:
        return len(self.completed) + len(self.failed) + len(self.waiting)

    def is_known(self, step_id: str) -> bool:
        return (
            step_id in self.completed
            or step_id in self.failed
            or step_id in self.waiting
            or step_id in self.running
        )


def _final_status(cancelled: bool, state: _RunState) -> str:
    if cancelled:
        return RUN_CANCELLED
    if state.failed:
        return RUN_FAILED
    if state.waiting:
        return RUN_WAITING_APPROVAL
    return RUN_SUCCESS


def _error_summary(
    final_status: str, state: _RunState, publish_error: str | None
) -> dict[str, Any] | None:
    """What the run record says went wrong (None for a success)."""
    if final_status == RUN_FAILED:
        summary: dict[str, Any] = {"failed_steps": sorted(state.failed)}
        if publish_error:
            summary["publish_error"] = publish_error
        return summary
    if final_status == RUN_WAITING_APPROVAL:
        return {"waiting_approval": sorted(state.waiting)}
    if final_status == RUN_CANCELLED:
        return {"cancelled": True}
    return None


class WorkflowScheduler:
    """Orchestrates parallel step execution based on DAG dependencies and error handling strategies."""

    def __init__(
        self,
        workflow: WorkflowDefinition,
        connectors: dict[str, Any] | None = None,
        repository: RunRepository | None = None,
        max_concurrency: int = 5,
        step_factory: Callable[[str], Step] | None = None,
        read_models: Any = None,
    ) -> None:
        self.workflow = workflow
        # Connectors passed in are owned (and closed) by the caller.
        self._owns_connectors = connectors is None
        self.connectors: dict[str, Any] = connectors if connectors is not None else {}
        self.repository = repository
        self.read_models = read_models
        self.max_concurrency = max_concurrency
        self.step_factory = step_factory or create_step
        self.dag = DAG(workflow.steps)

    async def _persist_step(self, run_id: str, step_id: str, status: str, **kwargs: Any) -> None:
        if self.repository:
            await self.repository.create_or_update_step_run(run_id, step_id, status, **kwargs)

    async def run(
        self,
        inputs: dict[str, Any] | None = None,
        run_id: str | None = None,
        resume_from_existing: bool = False,
    ) -> tuple[str, str, Context]:
        """Execute a workflow run.

        Returns (run_id, final_status, context) where final_status is one of
        ``success``, ``failed``, ``cancelled`` or ``waiting_approval``.
        """
        if self._owns_connectors:
            self.connectors = build_connectors(self.workflow)
        try:
            return await self._run(inputs, run_id, resume_from_existing)
        finally:
            if self._owns_connectors:
                await close_connectors(self.connectors)
                self.connectors = {}

    async def _run(
        self,
        inputs: dict[str, Any] | None,
        run_id: str | None,
        resume_from_existing: bool,
    ) -> tuple[str, str, Context]:
        active_run_id = run_id or f"run_{uuid.uuid4().hex[:16]}"
        run_start_time = datetime.now(UTC)
        effective_inputs = self._effective_inputs(inputs)
        ctx = await self._build_context(active_run_id, effective_inputs)
        dev_log_workflow_start(self.workflow.name, active_run_id, effective_inputs)

        await self._rehydrate(ctx, active_run_id, resume_from_existing)
        await self._persist_run_start(active_run_id, effective_inputs)

        state = _RunState(
            completed={
                s.id
                for s in self.workflow.steps
                if ctx.step_statuses.get(s.id) in ("success", "skipped")
            },
            semaphore=asyncio.Semaphore(self.max_concurrency),
            strategy=self.workflow.on_error.strategy if self.workflow.on_error else "stop",
        )
        cancelled = False
        try:
            await self._schedule_loop(ctx, active_run_id, state)
        except asyncio.CancelledError:
            cancelled = True
            for task in state.running.values():
                task.cancel()
            if state.running:
                await asyncio.gather(*state.running.values(), return_exceptions=True)

        final_status = _final_status(cancelled, state)
        final_outputs: dict[str, Any] = {}
        publish_error: str | None = None
        if final_status == RUN_SUCCESS and self.workflow.publish:
            final_outputs, publish_error = await self._publish(
                ctx, active_run_id, self.workflow.publish
            )
            if publish_error:
                final_status = RUN_FAILED
        await self._persist_run_end(
            active_run_id, final_status, final_outputs, state, publish_error
        )

        duration_sec = (datetime.now(UTC) - run_start_time).total_seconds()
        dev_log_workflow_finish(
            self.workflow.name, active_run_id, final_status, int(duration_sec * 1000)
        )
        GLOBAL_METRICS.record_run(self.workflow.name, final_status, duration_sec)
        return active_run_id, final_status, ctx

    def _effective_inputs(self, inputs: dict[str, Any] | None) -> dict[str, Any]:
        """Workflow input defaults, overridden by the run's inputs."""
        effective = {
            name: cfg.default
            for name, cfg in self.workflow.inputs.items()
            if cfg.default is not None
        }
        if inputs:
            effective.update(inputs)
        return effective

    async def _build_context(self, run_id: str, inputs: dict[str, Any]) -> Context:
        approvals: dict[str, dict[str, Any]] = {}
        if self.repository:
            approvals = await self.repository.get_approval_decisions(run_id)
        ctx = Context(
            run_id=run_id,
            inputs=inputs,
            env=self.workflow.env,
            connectors=self.connectors,
            approvals=approvals,
            resources={"read_models": self.read_models, "approval_requested_at": {}},
        )
        if self.repository:
            repo = self.repository

            async def _step_progress(step_id: str, progress: dict[str, Any]) -> None:
                await repo.update_step_progress(run_id, step_id, progress)

            ctx.resources["step_progress"] = _step_progress

        # Workflow definitions are trusted (loaded from disk); run inputs are not,
        # so logging behaviour can only be changed by the workflow env.
        if self.workflow.env.get("OPSFLOW_DEV", "").strip().lower() in ("1", "true", "yes", "on"):
            from opsflow.core.logger import set_dev_mode

            set_dev_mode(True)
        return ctx

    async def _rehydrate(self, ctx: Context, run_id: str, resume_from_existing: bool) -> None:
        """Load the state of an earlier attempt (crash resume / approval resume / replay)."""
        if not self.repository:
            return
        for sr in await self.repository.get_step_runs(run_id):
            if sr.status == "waiting_approval" and sr.started_at is not None:
                started = sr.started_at
                if started.tzinfo is None:
                    started = started.replace(tzinfo=UTC)
                ctx.resources["approval_requested_at"][sr.step_id] = started.isoformat()
            if resume_from_existing and sr.status in ("success", "skipped"):
                ctx.record_step_status(sr.step_id, sr.status)
                if sr.outputs and "data" in sr.outputs:
                    ctx.record_step_output(sr.step_id, sr.outputs["data"])

    async def _persist_run_start(self, run_id: str, inputs: dict[str, Any]) -> None:
        if not self.repository:
            return
        if not await self.repository.get_run(run_id):
            await self.repository.create_run(run_id, self.workflow.name, inputs)
        await self.repository.update_run_status(run_id, "running", clear_error=True)

    async def _publish(
        self, ctx: Context, run_id: str, pub: PublishConfig
    ) -> tuple[dict[str, Any], str | None]:
        """The run's published dataset, and the error when saving it failed (that fails the run)."""
        pub_source = ctx.interpolate(pub.source)
        if self.read_models is None or pub_source in (None, "", [], {}):
            return {pub.dataset: pub_source}, None
        try:
            await self.read_models.save_published_dataset(
                dataset=pub.dataset,
                source_run_id=run_id,
                records=pub_source,
                mode=pub.mode,
                keys=pub.key,
            )
        except Exception as exc:  # publishing failure fails the run
            return {pub.dataset: pub_source}, f"{exc.__class__.__name__}: {exc}"
        return {pub.dataset: pub_source}, None

    async def _persist_run_end(
        self,
        run_id: str,
        final_status: str,
        outputs: dict[str, Any],
        state: _RunState,
        publish_error: str | None,
    ) -> None:
        if not self.repository:
            return
        error_summary = _error_summary(final_status, state, publish_error)
        await asyncio.shield(
            self.repository.update_run_status(
                run_id,
                status=final_status,
                outputs=outputs,
                error=error_summary,
                clear_error=error_summary is None,
            )
        )
        if final_status in (RUN_CANCELLED, RUN_FAILED):
            await asyncio.shield(self.repository.cancel_unfinished_step_runs(run_id))

    async def _schedule_loop(self, ctx: Context, run_id: str, state: _RunState) -> None:
        total = len(self.workflow.steps)
        while state.finished_count() < total:
            ready_steps = await self._ready_steps(ctx, run_id, state)
            if not ready_steps and not state.running:
                break  # No more progress possible (blocked by failures or approvals)

            for step in ready_steps:
                executor = StepExecutor(
                    step_config=step,
                    defaults=self.workflow.defaults,
                    step_factory=self.step_factory,
                )
                state.running[step.id] = asyncio.create_task(
                    self._run_step(ctx, run_id, step, executor, state.semaphore)
                )

            done, _ = await asyncio.wait(
                state.running.values(), return_when=asyncio.FIRST_COMPLETED
            )
            if await self._collect_done(ctx, run_id, state, done):
                return

    async def _ready_steps(self, ctx: Context, run_id: str, state: _RunState) -> list[StepConfig]:
        """Steps whose dependencies are finished; those behind a failed dependency are skipped."""
        ready: list[StepConfig] = []
        for step in self.workflow.steps:
            if state.is_known(step.id):
                continue
            # Steps behind an approval gate stay blocked until it is decided.
            if any(dep in state.waiting for dep in step.needs):
                continue
            if not all(dep in state.completed or dep in state.failed for dep in step.needs):
                continue
            if step.run_if == "all_success" and any(dep in state.failed for dep in step.needs):
                ctx.record_step_status(step.id, "skipped")
                state.completed.add(step.id)
                await self._persist_step(run_id, step.id, "skipped")
                continue
            ready.append(step)
        return ready

    async def _collect_done(
        self, ctx: Context, run_id: str, state: _RunState, done: set[asyncio.Task[Result]]
    ) -> bool:
        """Sort the finished steps; True when a failure stops the run (strategy ``stop``)."""
        for sid in [sid for sid, task in state.running.items() if task in done]:
            state.running.pop(sid).result()
            step_status = ctx.step_statuses.get(sid, "failed")
            if step_status == "waiting_approval":
                state.waiting.add(sid)
            elif step_status == "failed" and not self.dag.step_map[sid].continue_on_error:
                state.failed.add(sid)
                if state.strategy == "stop":
                    await self._cancel_running(run_id, state)
                    return True
            else:
                state.completed.add(sid)
        return False

    async def _cancel_running(self, run_id: str, state: _RunState) -> None:
        for other_id, t in list(state.running.items()):
            t.cancel()
            await asyncio.gather(t, return_exceptions=True)
            await self._persist_step(run_id, other_id, "cancelled")
        state.running.clear()

    async def _run_step(
        self,
        ctx: Context,
        run_id: str,
        st: StepConfig,
        ex: StepExecutor,
        semaphore: asyncio.Semaphore,
    ) -> Result:
        async with semaphore:
            await self._persist_step(run_id, st.id, "running")
            res: Result = await ex.execute(ctx)
            err_dict = (
                {"kind": res.error.kind, "code": res.error.code, "message": res.error.message}
                if res.error
                else None
            )
            st_status = ctx.step_statuses.get(st.id, "failed")
            if st_status == "waiting_approval":
                # Keep the original "waiting since" timestamp for timeout policies.
                if self.repository:
                    await self.repository.create_or_update_step_run(
                        run_id,
                        st.id,
                        "waiting_approval",
                        attempt=res.meta.get("attempts", 1),
                        latency_ms=res.meta.get("latency_ms", 0),
                        outputs={
                            k: res.meta.get(k)
                            for k in ("assignees", "message", "timeout_sec", "on_timeout")
                        },
                        error=err_dict,
                    )
                    requested = ctx.resources["approval_requested_at"].get(st.id)
                    if requested:
                        await self._restore_step_started_at(run_id, st.id, requested)
            else:
                await self._persist_step(
                    run_id,
                    st.id,
                    st_status,
                    attempt=res.meta.get("attempts", 1),
                    latency_ms=res.meta.get("latency_ms", 0),
                    outputs=res.data,
                    error=err_dict,
                )
            GLOBAL_METRICS.record_step(
                self.workflow.name,
                st.id,
                st_status,
                res.meta.get("latency_ms", 0) / 1000.0,
                error_kind=res.error.kind if res.error else None,
            )
            return res

    async def _restore_step_started_at(self, run_id: str, step_id: str, iso_ts: str) -> None:
        """Re-apply the original waiting timestamp after a re-evaluation."""
        if not self.repository:
            return
        from sqlalchemy import update

        from opsflow.store.models import StepRunRecord

        async with self.repository.session_factory() as session:
            await session.execute(
                update(StepRunRecord)
                .where(StepRunRecord.run_id == run_id, StepRunRecord.step_id == step_id)
                .values(started_at=datetime.fromisoformat(iso_ts))
            )
            await session.commit()
