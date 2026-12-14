"""Public API Pydantic schemas for request and response models.

Kept separate from internal database models per Section 12 of AGENTS.md.
"""

from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class ProblemDetails(BaseModel):
    """RFC 7807 compliant problem details error representation."""

    model_config = ConfigDict(extra="allow")

    type: str = "about:blank"
    title: str
    status: int
    detail: str
    code: str
    instance: str | None = None
    errors: list[dict[str, Any]] | None = None


class InputParamSchema(BaseModel):
    """Schema describing an accepted workflow input parameter."""

    type: str
    required: bool = False
    default: Any = None
    description: str | None = None


class WorkflowSummary(BaseModel):
    """Summary of a registered workflow."""

    name: str
    version: str
    description: str | None = None
    trigger_type: str
    inputs: dict[str, InputParamSchema] = Field(default_factory=dict)


class WorkflowDetail(BaseModel):
    """Detailed metadata for a specific workflow."""

    name: str
    version: str
    description: str | None = None
    trigger: dict[str, Any]
    inputs: dict[str, InputParamSchema] = Field(default_factory=dict)
    env: dict[str, str] = Field(default_factory=dict)
    steps_count: int
    publish_dataset: str | None = None


class RunContext(BaseModel):
    """Who asks for the run, by doing what (shown in OpsFlow Portal). Never a secret."""

    actor_id: str = Field(default="", max_length=200, description="Login name (ssoId) of the user")
    actor_name: str = Field(default="", max_length=200, description="Employee number and name")
    action: str = Field(default="", max_length=200, description="What the user did, e.g. 'Look up items in EMS'")
    screen: str = Field(default="", max_length=200, description="Screen of the calling app, e.g. '/qcode'")


class StartRunRequest(BaseModel):
    """Payload to trigger a new workflow run."""

    inputs: dict[str, Any] = Field(default_factory=dict)
    idempotency_key: str | None = None
    context: RunContext | None = None


class StartRunResponse(BaseModel):
    """Response returned upon accepting a workflow run (HTTP 202)."""

    run_id: str
    workflow_name: str
    status: str
    created_at: str


class RunStatusResponse(BaseModel):
    """Execution status and metadata for a run."""

    run_id: str
    workflow_name: str
    status: str
    inputs: dict[str, Any] = Field(default_factory=dict)
    outputs: dict[str, Any] = Field(default_factory=dict)
    error: dict[str, Any] | None = None
    created_at: str
    started_at: str | None = None
    completed_at: str | None = None
    trigger: str = "api"
    consumer_id: str = ""
    actor_id: str = ""
    actor_name: str = ""
    action: str = ""
    screen: str = ""


class RunListResponse(BaseModel):
    """Paginated list of workflow runs."""

    items: list[RunStatusResponse]
    total: int
    limit: int
    offset: int


class ReplayRunRequest(BaseModel):
    """Payload to replay or resume an existing run."""

    resume_from_failed: bool = True
    new_run: bool = False
    inputs: dict[str, Any] | None = None


class StepRunResponse(BaseModel):
    """Execution status and logs for a single workflow step."""

    step_id: str
    status: str
    attempt: int
    latency_ms: int
    outputs: Any = None
    started_at: str | None = None
    completed_at: str | None = None
    error: dict[str, Any] | None = None
    # Live progress of a long step (foreach): {"done", "total", "failed"}; None otherwise.
    progress: dict[str, Any] | None = None


class DatasetQueryResponse(BaseModel):
    """Paginated result set for a published dataset query."""

    dataset: str
    items: list[dict[str, Any]]
    next_cursor: str | None = None
    count: int


class WebhookSubscriptionRequest(BaseModel):
    """Request to register an outbound webhook consumer."""

    target_url: str
    event_types: list[str] = Field(default_factory=lambda: ["*"])
    secret: str | None = None


class WebhookSubscriptionResponse(BaseModel):
    """Registration confirmation for an outbound webhook."""

    id: str
    target_url: str
    event_types: list[str]
    created_at: str
