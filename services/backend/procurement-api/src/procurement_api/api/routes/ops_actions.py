"""Operations area, actions (``ops.run``: super admins): start, replay, cancel and delete runs, decide
approvals, reload workflows. Proxied to ops-workflow like the reads (api/routes/ops.py).

Each action is logged with the user who did it. Approvals are decided by the logged-in user: the
engine records procurement-api's key as the decider, so the comment it stores starts with the user.
"""

from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, Header, Path, Request, status

from procurement_api import run_context
from procurement_api.api.auth import require
from procurement_api.api.routes.ops import ERRORS, RunId, console
from procurement_api.models import UserSession
from procurement_api.ops_models import (
    DecisionIn,
    DecisionOut,
    ReloadOut,
    ReplayIn,
    RunChange,
    StartedRun,
    TriggerIn,
)

router = APIRouter(prefix="/api/v1/ops", tags=["Operations"])
logger = logging.getLogger(__name__)

OpsRunner = Annotated[UserSession, require("ops.run")]
WorkflowName = Annotated[str, Path(pattern=r"^[A-Za-z0-9_.\-]{1,100}$")]
StepId = Annotated[str, Path(pattern=r"^[A-Za-z0-9_\-]{1,128}$")]
_ACTION_ERRORS = {**ERRORS, 409: {"description": "OPS_CONFLICT (the run is not in a state for this)"}}


def who(user: UserSession) -> str:
    """The user as the engine's records show it: "VH000001 Alice (alice01)"."""
    name = " ".join(p for p in (user.employee_number, user.employee_name) if p)
    return f"{name} ({user.sso_id})" if name else user.sso_id


def _log(user: UserSession, action: str, target: str) -> None:
    logger.info("Operations: %s %s by %s", action, target, user.employee_number)


@router.post("/workflows/reload", summary="Reload the workflow definitions", response_model=ReloadOut,
             responses=ERRORS)
async def reload_workflows(request: Request, user: OpsRunner) -> ReloadOut:
    body = await console(request).send("POST", "/workflows/reload", "ops_reload")
    _log(user, "reloaded", "the workflows")
    return ReloadOut.model_validate(body)


@router.post("/workflows/{name}/runs", summary="Start a workflow run", response_model=StartedRun,
             status_code=status.HTTP_202_ACCEPTED, responses=_ACTION_ERRORS)
async def start_run(
    request: Request,
    name: WorkflowName,
    body: TriggerIn,
    user: OpsRunner,
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key", max_length=200)] = None,
) -> StartedRun:
    key = idempotency_key or body.idempotency_key
    payload = {"inputs": body.inputs, "idempotency_key": key, "context": run_context.payload()}
    headers = {"Idempotency-Key": key} if key else None
    started = await console(request).send("POST", f"/workflows/{name}/runs", "ops_trigger",
                                          body=payload, headers=headers)
    _log(user, "started", name)
    return StartedRun.model_validate(started)


@router.post("/runs/{run_id}/replay", summary="Replay or resume a run", response_model=StartedRun,
             status_code=status.HTTP_202_ACCEPTED, responses=_ACTION_ERRORS)
async def replay_run(request: Request, run_id: RunId, body: ReplayIn, user: OpsRunner) -> StartedRun:
    started = await console(request).send("POST", f"/runs/{run_id}/replay", "ops_replay", body=body.model_dump())
    _log(user, "replayed", run_id)
    return StartedRun.model_validate(started)


@router.post("/runs/{run_id}/cancel", summary="Cancel a run", response_model=RunChange, responses=_ACTION_ERRORS)
async def cancel_run(request: Request, run_id: RunId, user: OpsRunner) -> RunChange:
    answer = await console(request).send("POST", f"/runs/{run_id}/cancel", "ops_cancel")
    _log(user, "cancelled", run_id)
    return RunChange.model_validate(answer)


@router.post("/runs/{run_id}/approvals/{step_id}", summary="Approve or reject a waiting step",
             response_model=DecisionOut, responses=_ACTION_ERRORS)
async def decide_approval(request: Request, run_id: RunId, step_id: StepId, body: DecisionIn,
                          user: OpsRunner) -> DecisionOut:
    by = who(user)
    comment = f"{by}: {body.comment}" if body.comment else by
    answer = await console(request).send("POST", f"/runs/{run_id}/approvals/{step_id}", "ops_decide",
                                         body={"decision": body.decision, "comment": comment})
    _log(user, f"decided {body.decision} on step {step_id} of", run_id)
    return DecisionOut(run_id=run_id, step_id=step_id, decision=body.decision, decided_by=user.employee_number,
                       status=str(answer.get("status", "")))


@router.delete("/runs/{run_id}/logs", summary="Delete a run's log", response_model=RunChange,
               responses=ERRORS)
async def delete_run_logs(request: Request, run_id: RunId, user: OpsRunner) -> RunChange:
    answer = await console(request).send("DELETE", f"/runs/{run_id}/logs", "ops_delete_logs")
    _log(user, "deleted the log of", run_id)
    return RunChange.model_validate(answer)


@router.delete("/runs/{run_id}", summary="Delete a run", response_model=RunChange, responses=ERRORS)
async def delete_run(request: Request, run_id: RunId, user: OpsRunner) -> RunChange:
    answer = await console(request).send("DELETE", f"/runs/{run_id}", "ops_delete_run")
    _log(user, "deleted", run_id)
    return RunChange.model_validate(answer)


@router.delete("/runs", summary="Delete every run and log", response_model=RunChange, responses=ERRORS)
async def delete_all_runs(request: Request, user: OpsRunner) -> RunChange:
    answer = await console(request).send("DELETE", "/runs", "ops_delete_all")
    _log(user, "deleted", "every run")
    return RunChange.model_validate(answer)
