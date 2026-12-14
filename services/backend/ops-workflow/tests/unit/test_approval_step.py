"""Unit tests for ApprovalStep."""

from datetime import UTC, datetime, timedelta

import pytest

from opsflow.core.context import Context
from opsflow.steps.approval import ApprovalStep


@pytest.mark.asyncio
async def test_approval_step_approved_via_recorded_decision() -> None:
    step = ApprovalStep()
    ctx = Context(
        run_id="run_app_01",
        approvals={"gate": {"decision": "approve", "by": "alice", "comment": "LGTM"}},
    )

    res = await step.execute({"_step_id": "gate", "assignees": ["alice"], "timeout": "1h"}, ctx)
    assert res.ok is True
    assert res.data["status"] == "approved"
    assert res.data["approved_by"] == "alice"
    assert res.data["comment"] == "LGTM"


@pytest.mark.asyncio
async def test_approval_step_rejected_via_recorded_decision() -> None:
    step = ApprovalStep()
    ctx = Context(
        run_id="run_app_02",
        approvals={"gate": {"decision": "reject", "by": "bob", "comment": "Budget exceeded"}},
    )

    res = await step.execute({"_step_id": "gate", "assignees": ["bob"]}, ctx)
    assert res.ok is False
    assert res.error is not None
    assert res.error.code == "APPROVAL_REJECTED"
    assert "Budget exceeded" in res.error.message


@pytest.mark.asyncio
async def test_approval_step_ignores_decisions_in_run_inputs() -> None:
    """Whoever triggers a run must not be able to approve it through inputs."""
    step = ApprovalStep()
    ctx = Context(
        run_id="run_app_03",
        inputs={
            "approval_decision": "approved",
            "approvals": {"gate": {"decision": "approve", "by": "mallory"}},
        },
    )
    res = await step.execute({"_step_id": "gate", "assignees": ["alice"]}, ctx)
    assert res.ok is False
    assert res.error is not None
    assert res.error.code == "APPROVAL_PENDING"


@pytest.mark.asyncio
async def test_approval_step_timeout_policy_approve() -> None:
    step = ApprovalStep()
    ctx = Context(run_id="run_app_04")
    requested = (datetime.now(UTC) - timedelta(hours=2)).isoformat()

    res = await step.execute(
        {"_step_id": "gate", "timeout": "1h", "on_timeout": "approve", "_requested_at": requested},
        ctx,
    )
    assert res.ok is True
    assert res.data["approved_by"] == "timeout_policy"


@pytest.mark.asyncio
async def test_approval_step_timeout_policy_reject() -> None:
    step = ApprovalStep()
    ctx = Context(run_id="run_app_05")
    requested = (datetime.now(UTC) - timedelta(minutes=5)).isoformat()

    res = await step.execute(
        {"_step_id": "gate", "timeout": "60s", "on_timeout": "reject", "_requested_at": requested},
        ctx,
    )
    assert res.ok is False
    assert res.error is not None
    assert res.error.code == "APPROVAL_TIMEOUT"


@pytest.mark.asyncio
async def test_approval_step_not_yet_timed_out_is_pending() -> None:
    step = ApprovalStep()
    ctx = Context(run_id="run_app_06")
    requested = datetime.now(UTC).isoformat()

    res = await step.execute(
        {"_step_id": "gate", "timeout": "1h", "on_timeout": "approve", "_requested_at": requested},
        ctx,
    )
    assert res.ok is False
    assert res.error is not None
    assert res.error.code == "APPROVAL_PENDING"
    assert res.meta["waiting_approval"] is True


@pytest.mark.asyncio
async def test_approval_step_pending_without_decision() -> None:
    step = ApprovalStep()
    ctx = Context(run_id="run_app_07", inputs={})

    res = await step.execute({"_step_id": "gate", "assignees": ["carol"]}, ctx)
    assert res.ok is False
    assert res.error is not None
    assert res.error.code == "APPROVAL_PENDING"
    assert res.meta["assignees"] == ["carol"]


@pytest.mark.asyncio
async def test_approval_step_default_decision_approve() -> None:
    step = ApprovalStep()
    res = await step.execute({"_step_id": "gate", "default_decision": "approve"}, Context(run_id="r"))
    assert res.ok is True
    assert res.data["approved_by"] == "default_policy"
