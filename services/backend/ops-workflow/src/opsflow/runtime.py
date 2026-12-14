"""Engine runtime: owns run tasks, connectors, cron triggers, approvals and webhooks.

The API layer delegates every run lifecycle operation to :class:`EngineRuntime`
so that:

* runs execute as tracked ``asyncio`` tasks (``cancel`` really stops them and
  ``?wait=`` never re-executes a run);
* connectors (HTTP clients + EMS sessions) are reused across runs and closed on
  shutdown;
* the number of concurrently executing runs is bounded by
  ``OPSFLOW_WORKER_CONCURRENCY``;
* cron triggers, approval timeouts and outbound webhooks are actually wired.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from opsflow.core.models import WorkflowDefinition
from opsflow.core.parser import load_workflow_from_file
from opsflow.core.scheduler import (
    RUN_CANCELLED,
    RUN_FAILED,
    RUN_SUCCESS,
    RUN_WAITING_APPROVAL,
    WorkflowScheduler,
    build_connectors,
    close_connectors,
)
from opsflow.publishers.webhooks import OutboundWebhookPublisher
from opsflow.read_models.storage import ReadModelStorage
from opsflow.settings import Settings, get_settings
from opsflow.store.repository import RunRepository

logger = logging.getLogger("opsflow.runtime")

RUN_EVENT_TYPES = {
    RUN_SUCCESS: "run.succeeded",
    RUN_FAILED: "run.failed",
    RUN_CANCELLED: "run.cancelled",
    RUN_WAITING_APPROVAL: "run.waiting_approval",
}


class EngineRuntime:
    """Process-wide coordinator for workflow execution."""

    def __init__(
        self,
        repository: RunRepository,
        read_models: ReadModelStorage,
        registry: dict[str, WorkflowDefinition],
        settings: Settings | None = None,
    ) -> None:
        self.repository = repository
        self.read_models = read_models
        self.registry = registry
        self.settings = settings or get_settings()
        self._tasks: dict[str, asyncio.Task[str]] = {}
        self._run_slots = asyncio.Semaphore(self.settings.worker_concurrency)
        self._connectors: dict[str, tuple[str, dict[str, Any]]] = {}
        self._connector_lock = asyncio.Lock()
        self._idempotency: dict[str, str] = {}
        self._webhooks = OutboundWebhookPublisher()
        self._background: set[asyncio.Task[Any]] = set()
        self._cron: Any = None
        self._sweeper: asyncio.Task[None] | None = None

    # ------------------------------------------------------------ lifecycle
    async def start(self) -> None:
        """Recover interrupted runs and start cron + approval sweeper."""
        interrupted = await self.repository.mark_interrupted_runs(
            "Engine restarted while the run was in progress"
        )
        if interrupted:
            logger.warning("Marked %d interrupted run(s) as failed", interrupted)
        if self.settings.enable_cron:
            self._start_cron()
        if self.settings.approval_sweep_interval_sec > 0:
            self._sweeper = asyncio.create_task(self._approval_sweep_loop())

    async def shutdown(self) -> None:
        if self._cron is not None:
            self._cron.shutdown()
            self._cron = None
        if self._sweeper is not None:
            self._sweeper.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._sweeper
        for task in list(self._tasks.values()):
            task.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks.values(), return_exceptions=True)
        if self._background:
            await asyncio.gather(*self._background, return_exceptions=True)
        async with self._connector_lock:
            for _fp, conns in self._connectors.values():
                await close_connectors(conns)
            self._connectors.clear()

    # ------------------------------------------------------------ registry
    def load_workflows(self, directory: Path | None = None) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
        """(Re)load workflow definitions from disk into the registry."""
        wf_dir = directory or self.settings.workflows_dir
        loaded: list[dict[str, Any]] = []
        errors: list[dict[str, str]] = []
        if not wf_dir.is_dir():
            raise FileNotFoundError(f"Workflow directory not found: {wf_dir}")
        self.registry.clear()
        files = sorted(wf_dir.glob("*.yml")) + sorted(wf_dir.glob("*.yaml"))
        for yml_file in files:
            if yml_file.name.startswith(("_", ".")) or yml_file.name in ("dta.yaml", "dta.yml"):
                continue
            try:
                wf = load_workflow_from_file(yml_file)
            except Exception as exc:
                errors.append({"file": yml_file.name, "error": str(exc)})
                continue
            self.registry[wf.name] = wf
            loaded.append(
                {
                    "name": wf.name,
                    "version": wf.version,
                    "file": yml_file.name,
                    "trigger_type": wf.trigger.type,
                    "steps_count": len(wf.steps),
                }
            )
        if self._cron is not None:
            self._schedule_cron_jobs()
        return loaded, errors

    # ------------------------------------------------------------ connectors
    async def _connectors_for(self, wf: WorkflowDefinition) -> dict[str, Any]:
        """Return pooled connectors for a workflow, rebuilding them if its config changed."""
        fingerprint = json.dumps(
            {k: v.model_dump() for k, v in wf.connectors.items()}, sort_keys=True, default=str
        )
        async with self._connector_lock:
            cached = self._connectors.get(wf.name)
            if cached and cached[0] == fingerprint:
                return cached[1]
            if cached:
                await close_connectors(cached[1])
            conns = build_connectors(wf)
            self._connectors[wf.name] = (fingerprint, conns)
            return conns

    # ------------------------------------------------------------ runs
    def is_active(self, run_id: str) -> bool:
        task = self._tasks.get(run_id)
        return task is not None and not task.done()

    def idempotent_run_id(self, workflow_name: str, key: str | None) -> str | None:
        if not key:
            return None
        return self._idempotency.get(f"{workflow_name}:{key}")

    async def start_run(
        self,
        wf: WorkflowDefinition,
        inputs: dict[str, Any],
        run_id: str | None = None,
        *,
        create_record: bool = True,
        resume: bool = False,
        idempotency_key: str | None = None,
        trigger: str = "api",
        meta: dict[str, str] | None = None,
    ) -> str:
        """Create (optionally) and launch a run in the background. Returns its id.
        ``meta``: who started it (consumer_id, actor_id, actor_name, action, screen)."""
        target_id = run_id or f"run_{uuid.uuid4().hex[:16]}"
        if self.is_active(target_id):
            return target_id
        if idempotency_key:
            self._idempotency[f"{wf.name}:{idempotency_key}"] = target_id
        if create_record:
            await self.repository.create_run(
                target_id, wf.name, inputs, meta={**(meta or {}), "trigger": trigger}
            )
        else:
            await self.repository.update_run_status(target_id, "pending", clear_error=True)

        task = asyncio.create_task(
            self._execute(wf, target_id, inputs, resume, trigger), name=f"opsflow-run-{target_id}"
        )
        self._tasks[target_id] = task

        def _forget(done: asyncio.Task[str], rid: str = target_id) -> None:
            if self._tasks.get(rid) is done:
                self._tasks.pop(rid, None)

        task.add_done_callback(_forget)
        return target_id

    async def wait_for(self, run_id: str, timeout: float) -> str | None:
        """Wait up to ``timeout`` seconds without cancelling the run. Returns final status."""
        task = self._tasks.get(run_id)
        if task is None:
            rec = await self.repository.get_run(run_id)
            return rec.status if rec else None
        done, _ = await asyncio.wait({task}, timeout=timeout)
        if task in done and not task.cancelled():
            return task.result()
        rec = await self.repository.get_run(run_id)
        return rec.status if rec else None

    async def cancel(self, run_id: str) -> bool:
        """Cancel an active run. Returns True if a running task was cancelled."""
        task = self._tasks.get(run_id)
        if task is not None and not task.done():
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await asyncio.wait({task}, timeout=10)
            return True
        rec = await self.repository.get_run(run_id)
        if rec and rec.status in ("pending", "running", RUN_WAITING_APPROVAL):
            await self.repository.update_run_status(run_id, RUN_CANCELLED, error={"cancelled": True})
            await self.repository.cancel_unfinished_step_runs(run_id)
            await self._emit(rec.workflow_name, run_id, RUN_CANCELLED)
        return False

    async def _execute(
        self,
        wf: WorkflowDefinition,
        run_id: str,
        inputs: dict[str, Any],
        resume: bool,
        trigger: str,
    ) -> str:
        final_status = RUN_FAILED
        try:
            async with self._run_slots:
                connectors = await self._connectors_for(wf)
                scheduler = WorkflowScheduler(
                    wf,
                    connectors=connectors,
                    repository=self.repository,
                    read_models=self.read_models,
                )
                _rid, final_status, _ctx = await scheduler.run(
                    inputs=inputs, run_id=run_id, resume_from_existing=resume
                )
        except asyncio.CancelledError:
            # Cancelled while queued for a run slot (before the scheduler started).
            final_status = RUN_CANCELLED
            await asyncio.shield(
                self.repository.update_run_status(run_id, RUN_CANCELLED, error={"cancelled": True})
            )
        except Exception as exc:
            logger.exception("Run %s crashed", run_id)
            await self.repository.update_run_status(
                run_id, RUN_FAILED, error={"crash": f"{exc.__class__.__name__}: {exc}"}
            )
            final_status = RUN_FAILED
        self._spawn(self._emit(wf.name, run_id, final_status, trigger=trigger))
        return final_status

    # ------------------------------------------------------------ approvals
    async def decide_approval(
        self,
        run_id: str,
        step_id: str,
        decision: str,
        decided_by: str,
        comment: str = "",
    ) -> str:
        """Record a decision and resume the run. Returns the run id."""
        rec = await self.repository.get_run(run_id)
        if rec is None:
            raise LookupError(f"Run '{run_id}' not found")
        wf = self.registry.get(rec.workflow_name)
        if wf is None:
            raise LookupError(f"Workflow '{rec.workflow_name}' is not loaded")
        await self.repository.record_approval_decision(run_id, step_id, decision, decided_by, comment)
        await self.start_run(
            wf, dict(rec.inputs or {}), run_id, create_record=False, resume=True, trigger="approval"
        )
        return run_id

    async def resume_waiting_runs(self) -> int:
        """Re-evaluate waiting runs so that approval timeout policies are applied."""
        resumed = 0
        for rec in await self.repository.list_runs_by_status([RUN_WAITING_APPROVAL]):
            if self.is_active(rec.id):
                continue
            wf = self.registry.get(rec.workflow_name)
            if wf is None:
                continue
            if not await self._has_expired_approval(rec.id, wf):
                continue
            await self.start_run(
                wf, dict(rec.inputs or {}), rec.id, create_record=False, resume=True, trigger="approval_timeout"
            )
            resumed += 1
        return resumed

    async def _has_expired_approval(self, run_id: str, wf: WorkflowDefinition) -> bool:
        from opsflow.core.executor import parse_duration_seconds

        now = datetime.now(UTC)
        for sr in await self.repository.get_step_runs(run_id):
            if sr.status != RUN_WAITING_APPROVAL or sr.started_at is None:
                continue
            step = next((s for s in wf.steps if s.id == sr.step_id), None)
            timeout_raw = step.with_params.get("timeout", "24h") if step else "24h"
            started = sr.started_at if sr.started_at.tzinfo else sr.started_at.replace(tzinfo=UTC)
            if (now - started).total_seconds() >= parse_duration_seconds(timeout_raw):
                return True
        return False

    async def _approval_sweep_loop(self) -> None:
        while True:
            await asyncio.sleep(self.settings.approval_sweep_interval_sec)
            try:
                await self.resume_waiting_runs()
            except Exception:
                logger.exception("Approval sweep failed")

    # ------------------------------------------------------------ cron
    def _start_cron(self) -> None:
        from opsflow.triggers.cron import CronTriggerManager

        self._cron = CronTriggerManager(default_timezone=self.settings.timezone)
        self._schedule_cron_jobs()
        self._cron.start()

    def _schedule_cron_jobs(self) -> None:
        if self._cron is None:
            return
        wanted = {f"cron_{wf.name}" for wf in self.registry.values() if wf.trigger.type == "cron"}
        for job_id in self._cron.get_scheduled_job_ids():
            if job_id not in wanted:
                self._cron.scheduler.remove_job(job_id)
        for wf in self.registry.values():
            try:
                self._cron.schedule_workflow(wf, self._cron_fire)
            except Exception as exc:
                logger.error("Invalid cron trigger for workflow %s: %s", wf.name, exc)

    async def _cron_fire(self, wf: WorkflowDefinition) -> None:
        current = self.registry.get(wf.name, wf)
        await self.start_run(current, {}, trigger="cron")

    def scheduled_jobs(self) -> list[dict[str, Any]]:
        if self._cron is None:
            return []
        jobs = []
        for job in self._cron.scheduler.get_jobs():
            jobs.append(
                {
                    "id": job.id,
                    "next_run_time": job.next_run_time.isoformat() if job.next_run_time else None,
                }
            )
        return jobs

    # ------------------------------------------------------------ webhooks
    def _spawn(self, coro: Any) -> None:
        task = asyncio.create_task(coro)
        self._background.add(task)
        task.add_done_callback(self._background.discard)

    async def _emit(self, workflow_name: str, run_id: str, status: str, trigger: str = "api") -> None:
        """Deliver run lifecycle (and dataset) events to matching subscriptions."""
        try:
            subs = await self.repository.list_webhook_subscriptions()
        except Exception:
            logger.exception("Could not load webhook subscriptions")
            return
        if not subs:
            return

        events: list[dict[str, Any]] = []
        base = {
            "workflow_name": workflow_name,
            "run_id": run_id,
            "status": status,
            "trigger": trigger,
            "occurred_at": datetime.now(UTC).isoformat(),
        }
        events.append({"id": f"evt_{uuid.uuid4().hex[:16]}", "type": RUN_EVENT_TYPES.get(status, f"run.{status}"), "data": base})
        wf = self.registry.get(workflow_name)
        if status == RUN_SUCCESS and wf and wf.publish and wf.publish.event:
            events.append(
                {
                    "id": f"evt_{uuid.uuid4().hex[:16]}",
                    "type": wf.publish.event,
                    "data": {**base, "dataset": wf.publish.dataset},
                }
            )

        for event in events:
            for sub in subs:
                types = list(sub.event_types or [])
                if types and event["type"] not in types and "*" not in types:
                    continue
                ok = await self._webhooks.deliver(
                    event,
                    {"id": sub.id, "target_url": sub.target_url, "secret": sub.secret},
                    max_attempts=3,
                    base_delay_sec=0.5,
                )
                if bool(sub.degraded) == ok:
                    await self.repository.set_webhook_degraded(sub.id, not ok)

    @property
    def dead_letters(self) -> list[dict[str, Any]]:
        return list(self._webhooks.dead_letter_queue)
