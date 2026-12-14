"""Workflows API routes: discovery and triggering runs."""

from dataclasses import dataclass
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status

from opsflow.api.auth import AuthenticatedConsumer, require_scope
from opsflow.api.schemas import (
    InputParamSchema,
    StartRunRequest,
    StartRunResponse,
    WorkflowDetail,
    WorkflowSummary,
)
from opsflow.core.models import WorkflowDefinition
from opsflow.read_models.storage import ReadModelStorage
from opsflow.runtime import EngineRuntime
from opsflow.store.repository import RunRepository

router = APIRouter(prefix="/api/v1/workflows", tags=["Workflows"])

# Global registries initialized at app startup (tests may assign them directly).
WORKFLOW_REGISTRY: dict[str, WorkflowDefinition] = {}
IDEMPOTENCY_CACHE: dict[str, str] = {}
APP_REPO: RunRepository | None = None
APP_READ_MODELS: ReadModelStorage | None = None
APP_RUNTIME: EngineRuntime | None = None

# Input keys reserved for the engine; they are stripped from user supplied inputs.
RESERVED_INPUT_KEYS = frozenset({"approvals", "approval_decision", "_dev", "_log_file"})
MAX_WAIT_SECONDS = 300


def get_repository() -> RunRepository:
    if APP_REPO is None:
        raise RuntimeError("Repository not initialized")
    return APP_REPO


def get_read_models() -> ReadModelStorage:
    if APP_READ_MODELS is None:
        raise RuntimeError("ReadModelStorage not initialized")
    return APP_READ_MODELS


def get_runtime() -> EngineRuntime:
    """Return the engine runtime, creating a lightweight one if the app lifespan did not."""
    global APP_RUNTIME
    repo = get_repository()
    if APP_RUNTIME is None or APP_RUNTIME.repository is not repo:
        APP_RUNTIME = EngineRuntime(repo, get_read_models(), WORKFLOW_REGISTRY)
    return APP_RUNTIME


@dataclass
class RunServices:
    """The run store and the engine, the pair the run routes need."""

    repo: Annotated[RunRepository, Depends(get_repository)]
    runtime: Annotated[EngineRuntime, Depends(get_runtime)]


Services = Annotated[RunServices, Depends()]


@dataclass
class StartOptions:
    """How to start a run: the idempotency key and how long to wait for its end."""

    idempotency_key_header: Annotated[str | None, Header(alias="Idempotency-Key")] = None
    wait: Annotated[
        int | None,
        Query(ge=0, le=MAX_WAIT_SECONDS, description="Wait up to N seconds for completion"),
    ] = None


def sanitize_inputs(inputs: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in inputs.items() if k not in RESERVED_INPUT_KEYS}


def _input_schema(wf: WorkflowDefinition) -> dict[str, InputParamSchema]:
    return {
        k: InputParamSchema(
            type=v.type,
            required=v.required,
            default=v.default,
            description=v.description,
        )
        for k, v in wf.inputs.items()
    }


@router.get("", response_model=list[WorkflowSummary], summary="List workflows")
async def list_workflows(
    _consumer: Annotated[AuthenticatedConsumer, Depends(require_scope("workflows:read"))],
) -> list[WorkflowSummary]:
    """List all registered workflows and their input schemas."""
    return [
        WorkflowSummary(
            name=wf.name,
            version=wf.version,
            description=wf.description,
            trigger_type=wf.trigger.type,
            inputs=_input_schema(wf),
        )
        for wf in WORKFLOW_REGISTRY.values()
    ]


@router.post("/reload", summary="Reload workflow definitions from disk")
async def reload_workflows(
    _: Annotated[AuthenticatedConsumer, Depends(require_scope("workflows:reload"))],
    runtime: Annotated[EngineRuntime, Depends(get_runtime)],
) -> dict[str, Any]:
    """Reload all workflow definitions from disk into the runtime registry."""
    try:
        reloaded, errors = runtime.load_workflows()
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    return {
        "status": "ok" if not errors else "partial",
        "message": f"Successfully reloaded {len(reloaded)} workflow(s) from disk "
        f"({runtime.settings.workflows_dir.name})",
        "count": len(reloaded),
        "workflows": reloaded,
        "errors": errors,
        "scheduled_jobs": runtime.scheduled_jobs(),
    }


@router.get("/{name}", response_model=WorkflowDetail, summary="Get workflow metadata")
async def get_workflow(
    name: str,
    _consumer: Annotated[AuthenticatedConsumer, Depends(require_scope("workflows:read"))],
) -> WorkflowDetail:
    """Retrieve detailed metadata for a specific workflow (excluding secrets)."""
    wf = WORKFLOW_REGISTRY.get(name)
    if not wf:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Workflow '{name}' not found",
        )

    return WorkflowDetail(
        name=wf.name,
        version=wf.version,
        description=wf.description,
        trigger=wf.trigger.model_dump(),
        inputs=_input_schema(wf),
        env=wf.env,
        steps_count=len(wf.steps),
        publish_dataset=wf.publish.dataset if wf.publish else None,
    )


@router.post(
    "/{name}/runs",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=StartRunResponse,
    summary="Start a workflow run",
)
async def start_workflow_run(
    name: str,
    payload: StartRunRequest,
    consumer: Annotated[AuthenticatedConsumer, Depends(require_scope("runs:trigger"))],
    services: Services,
    opts: Annotated[StartOptions, Depends()],
) -> StartRunResponse:
    """Trigger a new asynchronous workflow run with idempotency protection.

    With ``?wait=N`` the request blocks up to N seconds; if the run has not
    finished by then it keeps running in the background (it is never restarted).
    """
    idempotency_key_header, wait = opts.idempotency_key_header, opts.wait
    repo, runtime = services.repo, services.runtime
    wf = WORKFLOW_REGISTRY.get(name)
    if not wf:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Workflow '{name}' not found",
        )

    effective_idem_key = idempotency_key_header or payload.idempotency_key
    cache_key = f"{name}:{effective_idem_key}" if effective_idem_key else None
    if cache_key and cache_key in IDEMPOTENCY_CACHE:
        existing_run = await repo.get_run(IDEMPOTENCY_CACHE[cache_key])
        if existing_run:
            return StartRunResponse(
                run_id=existing_run.id,
                workflow_name=existing_run.workflow_name,
                status=existing_run.status,
                created_at=existing_run.created_at.isoformat(),
            )

    meta = {"consumer_id": consumer.consumer_id}
    if payload.context:
        meta.update(payload.context.model_dump(exclude_defaults=True))
    run_id = await runtime.start_run(wf, sanitize_inputs(payload.inputs), meta=meta)
    if cache_key:
        IDEMPOTENCY_CACHE[cache_key] = run_id

    current_status = "pending"
    if wait:
        current_status = await runtime.wait_for(run_id, float(wait)) or "pending"

    record = await repo.get_run(run_id)
    return StartRunResponse(
        run_id=run_id,
        workflow_name=wf.name,
        status=record.status if record and wait else current_status,
        created_at=record.created_at.isoformat() if record else "",
    )
