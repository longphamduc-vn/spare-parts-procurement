"""Runs API routes: monitoring, logs, cancellation, replay and approvals."""

import logging
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response, status
from pydantic import BaseModel, Field

from opsflow.api.auth import AuthenticatedConsumer, require_scope
from opsflow.api.routes.workflows import (
    MAX_WAIT_SECONDS,
    WORKFLOW_REGISTRY,
    Services,
    get_repository,
    get_runtime,
    sanitize_inputs,
)
from opsflow.api.schemas import (
    ReplayRunRequest,
    RunListResponse,
    RunStatusResponse,
    StartRunResponse,
    StepRunResponse,
)
from opsflow.core.logger import get_run_log_path, get_run_logs_dir
from opsflow.runtime import EngineRuntime
from opsflow.store.models import RunRecord
from opsflow.store.repository import RunRepository

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/runs", tags=["Runs"])

RUN_ID_PATTERN = r"^[A-Za-z0-9_\-]{1,64}$"
RunId = Annotated[str, Path(pattern=RUN_ID_PATTERN, description="Run identifier")]


class ApprovalDecisionRequest(BaseModel):
    decision: Literal["approve", "reject"]
    comment: str = Field(default="", max_length=2000)


def _to_status(r: RunRecord) -> RunStatusResponse:
    return RunStatusResponse(
        run_id=r.id,
        workflow_name=r.workflow_name,
        status=r.status,
        inputs=r.inputs or {},
        outputs=r.outputs or {},
        error=r.error,
        created_at=r.created_at.isoformat(),
        started_at=r.started_at.isoformat() if r.started_at else None,
        completed_at=r.completed_at.isoformat() if r.completed_at else None,
        trigger=r.trigger or "api",
        consumer_id=r.consumer_id or "",
        actor_id=r.actor_id or "",
        actor_name=r.actor_name or "",
        action=r.action or "",
        screen=r.screen or "",
    )


async def _require_run(repo: RunRepository, run_id: str) -> RunRecord:
    run = await repo.get_run(run_id)
    if not run:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Run '{run_id}' not found",
        )
    return run


@dataclass
class RunListQuery:
    """Query parameters of the run list."""

    status: Annotated[str | None, Query(description="Filter by run status")] = None
    workflow_name: Annotated[str | None, Query(description="Filter by workflow name")] = None
    limit: Annotated[int, Query(ge=1, le=100, description="Items per page")] = 50
    offset: Annotated[int, Query(ge=0, description="Offset index")] = 0
    actor: Annotated[str | None, Query(description="Part of the ssoId or name of the user")] = None
    trigger: Annotated[str | None, Query(description="api, cron, replay, approval...")] = None


@router.get("", response_model=RunListResponse, summary="List runs with pagination and filters")
async def list_runs(
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("runs:read"))],
    repo: Annotated[RunRepository, Depends(get_repository)],
    q: Annotated[RunListQuery, Depends()],
) -> RunListResponse:
    """Retrieve paginated list of workflow runs with optional filters."""
    runs, total = await repo.list_runs(
        status=q.status, workflow_name=q.workflow_name, limit=q.limit, offset=q.offset,
        actor=q.actor, trigger=q.trigger,
    )
    return RunListResponse(items=[_to_status(r) for r in runs], total=total, limit=q.limit, offset=q.offset)


@router.get("/{run_id}", response_model=RunStatusResponse, summary="Get run status")
async def get_run_status(
    run_id: RunId,
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("runs:read"))],
    repo: Annotated[RunRepository, Depends(get_repository)],
) -> RunStatusResponse:
    """Retrieve run status, execution timestamps, and summary."""
    return _to_status(await _require_run(repo, run_id))


@router.get(
    "/{run_id}/steps",
    response_model=list[StepRunResponse],
    summary="Get per-step execution details",
)
async def get_run_steps(
    run_id: RunId,
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("runs:read"))],
    repo: Annotated[RunRepository, Depends(get_repository)],
) -> list[StepRunResponse]:
    """Retrieve per-step execution status, latency, and error diagnostics."""
    await _require_run(repo, run_id)
    step_runs = await repo.get_step_runs(run_id)
    return [
        StepRunResponse(
            step_id=sr.step_id,
            status=sr.status,
            attempt=sr.attempt,
            latency_ms=sr.latency_ms,
            outputs=sr.outputs,
            started_at=sr.started_at.isoformat() if sr.started_at else None,
            completed_at=sr.completed_at.isoformat() if sr.completed_at else None,
            error=sr.error,
            progress=sr.progress,
        )
        for sr in step_runs
    ]


@router.get("/{run_id}/result", summary="Get final published run result")
async def get_run_result(
    run_id: RunId,
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("runs:read"))],
    repo: Annotated[RunRepository, Depends(get_repository)],
) -> dict[str, Any]:
    """Retrieve final published outputs for a successful workflow run."""
    run = await _require_run(repo, run_id)
    if run.status != "success":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Run '{run_id}' has not succeeded (current status: {run.status})",
        )
    return run.outputs or {}


@router.get("/{run_id}/logs", summary="Get detailed execution log text for a run")
async def get_run_logs(
    run_id: RunId,
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("runs:read"))],
) -> Response:
    """Retrieve detailed execution log text for a specific run."""
    log_path = get_run_log_path(run_id)
    if log_path.exists():
        content = log_path.read_text(encoding="utf-8")
        if content.strip():
            return Response(content=content, media_type="text/plain; charset=utf-8")

    # Fallback: recover run entries from the global development log file.
    from opsflow.core.logger import get_log_file_path

    global_log = get_log_file_path()
    if global_log is not None and global_log.exists():
        matched: list[str] = []
        in_run_line = False
        for line in global_log.read_text(encoding="utf-8").splitlines():
            if f"[run_id={run_id}]" in line:
                matched.append(line)
                in_run_line = True
            elif in_run_line and not re.match(r"^\[\d{4}-\d{2}-\d{2}", line):
                matched.append(line)
            else:
                in_run_line = False
        if matched:
            return Response(content="\n".join(matched), media_type="text/plain; charset=utf-8")

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"No execution log file found for run '{run_id}'. (Ensure dev mode or log_file is active)",
    )


@router.delete("/{run_id}/logs", summary="Delete execution log file for a run")
async def delete_run_logs(
    run_id: RunId,
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("runs:delete"))],
) -> dict[str, Any]:
    """Delete the execution log file for a specific run."""
    log_path = get_run_log_path(run_id)
    if log_path.exists():
        log_path.unlink()
        return {
            "run_id": run_id,
            "status": "cleared",
            "message": f"Log file for run '{run_id}' has been cleared",
        }
    return {
        "run_id": run_id,
        "status": "not_found",
        "message": f"No log file found for run '{run_id}'",
    }


@router.delete("", summary="Delete all workflow runs and their execution logs")
async def delete_all_runs(
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("runs:delete"))],
    repo: Annotated[RunRepository, Depends(get_repository)],
    runtime: Annotated[EngineRuntime, Depends(get_runtime)],
) -> dict[str, Any]:
    """Cancel active runs, then permanently delete all runs, step runs and log files."""
    runs, _total = await repo.list_runs(status="running", limit=100)
    for r in runs:
        await runtime.cancel(r.id)
    deleted_count = await repo.delete_all_runs()

    deleted_logs_count = 0
    logs_dir = get_run_logs_dir()
    if logs_dir.is_dir():
        for f in logs_dir.glob("run_*.log"):
            try:
                f.unlink()
                deleted_logs_count += 1
            except OSError:
                logger.warning("Could not delete run log %s", f, exc_info=True)

    return {
        "status": "cleared",
        "deleted_count": deleted_count,
        "deleted_logs_count": deleted_logs_count,
        "message": f"Successfully purged {deleted_count} execution runs and {deleted_logs_count} log files",
    }


@router.delete("/{run_id}", summary="Delete a single workflow run")
async def delete_run(
    run_id: RunId,
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("runs:delete"))],
    repo: Annotated[RunRepository, Depends(get_repository)],
    runtime: Annotated[EngineRuntime, Depends(get_runtime)],
) -> dict[str, Any]:
    """Delete a specific run (cancelling it first if active), its step runs and its log file."""
    if runtime.is_active(run_id):
        await runtime.cancel(run_id)
    if not await repo.delete_run(run_id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Run '{run_id}' not found",
        )

    log_path = get_run_log_path(run_id)
    if log_path.exists():
        try:
            log_path.unlink()
        except OSError:
            logger.warning("Could not delete run log %s", log_path, exc_info=True)

    return {
        "run_id": run_id,
        "status": "deleted",
        "message": f"Run '{run_id}' has been permanently deleted",
    }


@router.post("/{run_id}/cancel", summary="Cancel a running run")
async def cancel_run(
    run_id: RunId,
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("runs:trigger"))],
    repo: Annotated[RunRepository, Depends(get_repository)],
    runtime: Annotated[EngineRuntime, Depends(get_runtime)],
) -> dict[str, str]:
    """Cancel an active, pending or approval-waiting workflow run."""
    run = await _require_run(repo, run_id)
    if run.status in ("success", "failed", "cancelled"):
        return {"run_id": run_id, "status": run.status, "message": "Run already completed"}

    await runtime.cancel(run_id)
    updated = await repo.get_run(run_id)
    final = updated.status if updated else "cancelled"
    return {"run_id": run_id, "status": final, "message": "Run cancelled successfully"}


@router.post(
    "/{run_id}/replay",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=StartRunResponse,
    summary="Replay or resume a workflow run",
)
async def replay_run(
    run_id: RunId,
    payload: ReplayRunRequest,
    consumer: Annotated[AuthenticatedConsumer, Depends(require_scope("runs:trigger"))],
    services: Services,
    wait: Annotated[
        int | None,
        Query(ge=0, le=MAX_WAIT_SECONDS, description="Wait up to N seconds for completion"),
    ] = None,
) -> StartRunResponse:
    """Replay a workflow run, optionally resuming from existing successful steps."""
    repo, runtime = services.repo, services.runtime
    existing_run = await _require_run(repo, run_id)
    if runtime.is_active(run_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Run '{run_id}' is still active; cancel it before replaying",
        )

    wf = WORKFLOW_REGISTRY.get(existing_run.workflow_name)
    if not wf:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Workflow definition '{existing_run.workflow_name}' is not loaded",
        )

    effective_inputs = dict(existing_run.inputs or {})
    if payload.inputs:
        effective_inputs.update(sanitize_inputs(payload.inputs))

    if payload.new_run:
        target_run_id = await runtime.start_run(
            wf, effective_inputs, trigger="replay", meta={"consumer_id": consumer.consumer_id}
        )
    else:
        target_run_id = await runtime.start_run(
            wf,
            effective_inputs,
            run_id,
            create_record=False,
            resume=payload.resume_from_failed,
            trigger="replay",
        )

    current_status = "pending"
    if wait:
        current_status = await runtime.wait_for(target_run_id, float(wait)) or "pending"

    return StartRunResponse(
        run_id=target_run_id,
        workflow_name=wf.name,
        status=current_status,
        created_at=datetime.now(UTC).isoformat(),
    )


@router.get("/{run_id}/approvals", summary="List approval gates of a run")
async def list_run_approvals(
    run_id: RunId,
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("runs:read"))],
    repo: Annotated[RunRepository, Depends(get_repository)],
) -> dict[str, Any]:
    """Return approval steps that are waiting plus decisions already recorded."""
    run = await _require_run(repo, run_id)
    decisions = await repo.get_approval_decisions(run_id)
    pending = []
    for sr in await repo.get_step_runs(run_id):
        if sr.status == "waiting_approval":
            info = (sr.outputs or {}).get("data") or {}
            pending.append(
                {
                    "step_id": sr.step_id,
                    "waiting_since": sr.started_at.isoformat() if sr.started_at else None,
                    "assignees": info.get("assignees", []),
                    "message": info.get("message"),
                    "timeout_sec": info.get("timeout_sec"),
                    "on_timeout": info.get("on_timeout"),
                }
            )
    return {"run_id": run_id, "status": run.status, "pending": pending, "decisions": decisions}


@router.post(
    "/{run_id}/approvals/{step_id}",
    status_code=status.HTTP_202_ACCEPTED,
    summary="Approve or reject a waiting approval step",
)
async def decide_run_approval(
    run_id: RunId,
    step_id: Annotated[str, Path(pattern=r"^[A-Za-z0-9_\-]{1,128}$")],
    payload: ApprovalDecisionRequest,
    consumer: Annotated[AuthenticatedConsumer, Depends(require_scope("approvals:decide"))],
    services: Services,
) -> dict[str, Any]:
    """Record a decision for a waiting approval step and resume the run."""
    repo, runtime = services.repo, services.runtime
    run = await _require_run(repo, run_id)
    if run.status != "waiting_approval" or runtime.is_active(run_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Run '{run_id}' is not waiting for approval (status: {run.status})",
        )
    step_run = next(
        (sr for sr in await repo.get_step_runs(run_id) if sr.step_id == step_id), None
    )
    if step_run is None or step_run.status != "waiting_approval":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Step '{step_id}' of run '{run_id}' is not waiting for approval",
        )

    assignees = ((step_run.outputs or {}).get("data") or {}).get("assignees") or []
    if assignees and not consumer.is_admin and consumer.consumer_id not in assignees:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Consumer '{consumer.consumer_id}' is not an assignee of step '{step_id}'",
        )

    await runtime.decide_approval(
        run_id, step_id, payload.decision, consumer.consumer_id, payload.comment
    )
    return {
        "run_id": run_id,
        "step_id": step_id,
        "decision": payload.decision,
        "decided_by": consumer.consumer_id,
        "status": "resumed",
    }
