"""Answers of the operations routes (api/routes/ops.py).

Same field names as ops-workflow's API (``opsflow/api/schemas.py`` and the runs routes), so the web
types ported from ops-portal stay as they are. Values a workflow defines itself (inputs, outputs,
step outputs, errors) are any JSON: ``JsonValue`` checks they are JSON, nothing more.
"""

from __future__ import annotations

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
