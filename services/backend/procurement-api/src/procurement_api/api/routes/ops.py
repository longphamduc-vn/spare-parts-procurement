"""Operations area of super admins: a proxy to ops-workflow's operator API.

``/api/v1/ops/*`` mirrors the engine's routes the old ops-portal called. The user needs ``ops.read``
(``ops.run`` for actions, ``ops.database`` for the database view; auth/permissions.py gives them to
super admins only). procurement-api calls the engine with its own key (``procurement_api.ops_console``).
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Path, Query, Request
from fastapi.responses import PlainTextResponse
from pydantic import TypeAdapter

from procurement_api.api.auth import require
from procurement_api.errors import AppError, NotFoundError
from procurement_api.models import UserSession
from procurement_api.ops_console import OpsConsole
from procurement_api.ops_models import (
    OpsHealth,
    Run,
    RunApprovals,
    RunList,
    StepRun,
    WorkflowSummary,
)

router = APIRouter(prefix="/api/v1/ops", tags=["Operations"])

OpsReader = Annotated[UserSession, require("ops.read")]
# Same pattern as ops-workflow's run ids: the id goes into the engine's URL.
RunId = Annotated[str, Path(pattern=r"^[A-Za-z0-9_\-]{1,64}$")]
MAX_PAGE = 100

_ERRORS: dict[int | str, dict[str, str]] = {
    403: {"description": "PERMISSION_DENIED (not a super admin)"},
    502: {"description": "OPSFLOW_FORBIDDEN, OPSFLOW_ERROR"},
    503: {"description": "OPS_CONSOLE_NOT_CONFIGURED, OPSFLOW_UNAVAILABLE"},
}
_workflows = TypeAdapter(list[WorkflowSummary])
_steps = TypeAdapter(list[StepRun])


def _console(request: Request) -> OpsConsole:
    console: OpsConsole = request.app.state.ops_console
    return console


@router.get("/health", summary="Is ops-workflow up", response_model=OpsHealth, responses=_ERRORS)
async def health(request: Request, _user: OpsReader) -> OpsHealth:
    try:
        body = await _console(request).get_json("/health", "ops_health")
    except AppError as exc:
        if exc.code != "OPSFLOW_UNAVAILABLE":
            raise
        return OpsHealth(status="unreachable", detail=exc.detail)
    return OpsHealth(status=str(body.get("status", "unknown")))


@router.get("/workflows", summary="Workflow catalogue", response_model=list[WorkflowSummary],
            responses=_ERRORS)
async def list_workflows(request: Request, _user: OpsReader) -> list[WorkflowSummary]:
    return _workflows.validate_python(await _console(request).get_json("/workflows", "ops_workflows"))


@router.get("/runs", summary="Runs, newest first", response_model=RunList, responses=_ERRORS)
async def list_runs(
    request: Request,
    _user: OpsReader,
    status: Annotated[str | None, Query(max_length=40)] = None,
    workflow_name: Annotated[str | None, Query(max_length=200)] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_PAGE)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> RunList:
    params = {"status": status, "workflow_name": workflow_name, "limit": limit, "offset": offset}
    return RunList.model_validate(await _console(request).get_json("/runs", "ops_runs", params))


@router.get("/runs/{run_id}", summary="One run", response_model=Run, responses=_ERRORS)
async def get_run(request: Request, run_id: RunId, _user: OpsReader) -> Run:
    return Run.model_validate(await _console(request).get_json(f"/runs/{run_id}", "ops_run"))


@router.get("/runs/{run_id}/steps", summary="Steps of a run", response_model=list[StepRun],
            responses=_ERRORS)
async def get_run_steps(request: Request, run_id: RunId, _user: OpsReader) -> list[StepRun]:
    return _steps.validate_python(await _console(request).get_json(f"/runs/{run_id}/steps", "ops_run_steps"))


@router.get("/runs/{run_id}/logs", summary="Execution log of a run (text)",
            response_class=PlainTextResponse, responses=_ERRORS)
async def get_run_logs(request: Request, run_id: RunId, _user: OpsReader) -> PlainTextResponse:
    try:
        text = await _console(request).get_text(f"/runs/{run_id}/logs", "ops_run_logs")
    except NotFoundError:
        text = ""  # no log written yet, or it was deleted: an empty log, not an error
    return PlainTextResponse(text)


@router.get("/runs/{run_id}/approvals", summary="Approval gates of a run", response_model=RunApprovals,
            responses=_ERRORS)
async def get_run_approvals(request: Request, run_id: RunId, _user: OpsReader) -> RunApprovals:
    body = await _console(request).get_json(f"/runs/{run_id}/approvals", "ops_run_approvals")
    return RunApprovals.model_validate(body)
