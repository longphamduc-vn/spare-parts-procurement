"""Answers of the operations routes (api/routes/ops.py).

Same field names as ops-workflow's API (``opsflow/api/schemas.py`` and the runs routes), so the web
types ported from ops-portal stay as they are. Values a workflow defines itself (inputs, outputs,
step outputs, errors) are any JSON: ``JsonValue`` checks they are JSON, nothing more.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, JsonValue


class OpsHealth(BaseModel):
    #: ``ok`` or ``unreachable`` (the engine did not answer).
    status: str
    detail: str = ""


class InputParam(BaseModel):
    type: str
    required: bool = False
    default: JsonValue = None
    description: str | None = None


class WorkflowSummary(BaseModel):
    name: str
    version: str
    description: str | None = None
    trigger_type: str
    inputs: dict[str, InputParam] = Field(default_factory=dict)


class Run(BaseModel):
    run_id: str
    workflow_name: str
    status: str
    inputs: dict[str, JsonValue] = Field(default_factory=dict)
    outputs: dict[str, JsonValue] = Field(default_factory=dict)
    error: dict[str, JsonValue] | None = None
    created_at: str
    started_at: str | None = None
    completed_at: str | None = None
    trigger: str = "api"
    consumer_id: str = ""
    actor_id: str = ""
    actor_name: str = ""
    action: str = ""
    screen: str = ""


class RunList(BaseModel):
    items: list[Run]
    total: int
    limit: int
    offset: int


class StepProgress(BaseModel):
    done: int = 0
    total: int = 0
    failed: int = 0


class StepRun(BaseModel):
    step_id: str
    status: str
    attempt: int
    latency_ms: int
    outputs: JsonValue = None
    started_at: str | None = None
    completed_at: str | None = None
    error: dict[str, JsonValue] | None = None
    progress: StepProgress | None = None


class RunLogs(BaseModel):
    run_id: str
    #: The engine's log text; empty when no log was written yet or it was deleted.
    text: str = ""


class PendingApproval(BaseModel):
    step_id: str
    waiting_since: str | None = None
    assignees: list[str] = Field(default_factory=list)
    message: str | None = None
    timeout_sec: float | None = None
    on_timeout: str | None = None


class ApprovalDecision(BaseModel):
    decision: str
    by: str = ""
    comment: str = ""
    decided_at: str = ""


class RunApprovals(BaseModel):
    run_id: str
    status: str
    pending: list[PendingApproval] = Field(default_factory=list)
    decisions: dict[str, ApprovalDecision] = Field(default_factory=dict)


# Actions (ops.run) ---------------------------------------------------------------------------

#: Room left in ops-workflow's 2000-character comment for the "<user>: " prefix.
MAX_COMMENT = 1700


class TriggerIn(BaseModel):
    inputs: dict[str, JsonValue] = Field(default_factory=dict)
    #: The same key twice starts one run (ops-workflow keeps it per workflow).
    idempotency_key: str | None = Field(default=None, max_length=200)


class ReplayIn(BaseModel):
    resume_from_failed: bool = True
    new_run: bool = False


class DecisionIn(BaseModel):
    """Who decides is the logged-in user: a ``by`` in the body is ignored."""

    decision: Literal["approve", "reject"]
    comment: str = Field(default="", max_length=MAX_COMMENT)


class StartedRun(BaseModel):
    run_id: str
    workflow_name: str
    status: str
    created_at: str = ""


class RunChange(BaseModel):
    """Answer of cancel / delete: what ops-workflow did."""

    run_id: str = ""
    status: str
    message: str = ""
    deleted_count: int | None = None
    deleted_logs_count: int | None = None


class DecisionOut(BaseModel):
    run_id: str
    step_id: str
    decision: str
    #: The logged-in user who decided.
    decided_by: str
    status: str


class ReloadOut(BaseModel):
    status: str
    message: str = ""
    count: int = 0
    workflows: list[JsonValue] = Field(default_factory=list)
    errors: list[JsonValue] = Field(default_factory=list)


class ConnectorHealth(BaseModel):
    #: Logical name: ``ops-workflow``, ``ems``, ``sso``, ``edms``.
    name: str
    #: The setting points at ems-simulation.
    simulated: bool
    #: ``online`` (answered), ``error`` (answered with a server error), ``offline`` (no answer).
    status: Literal["online", "error", "offline"]
    latency_ms: int | None = None
    http_status: int | None = None
    #: Why there was no answer (the error type), never a URL.
    detail: str = ""


class DatabaseTable(BaseModel):
    #: ``opsflow`` (the engine) or ``ems_sim`` (ems-simulation).
    db: str
    table: str
    description: str = ""
    row_count: int = 0
    columns: list[str] = Field(default_factory=list)


class DatabaseRows(BaseModel):
    db: str
    table: str
    columns: list[str]
    rows: list[dict[str, JsonValue]]
    total: int
    limit: int
    offset: int
