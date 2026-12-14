"""Unit tests for standard workflow step implementations."""

import pytest

from opsflow.core.context import Context
from opsflow.core.models import Result
from opsflow.steps.call import CallStep
from opsflow.steps.db_upsert import DbUpsertStep, NotifyStep
from opsflow.steps.join import JoinStep
from opsflow.steps.transform import TransformStep


class MockConnector:
    def __init__(self) -> None:
        self.last_op = ""
        self.last_params: dict = {}

    async def call(self, operation: str, params: dict) -> Result:
        self.last_op = operation
        self.last_params = params
        return Result(ok=True, data={"echo": operation, "received": params})


@pytest.mark.asyncio
async def test_call_step() -> None:
    mock_conn = MockConnector()
    ctx = Context(run_id="run_call", connectors={"test_conn": mock_conn})

    step = CallStep()
    config = {
        "connector": "test_conn",
        "operation": "/api/getData",
        "params": {"site": "SITE_A"},
    }

    res = await step.execute(config, ctx)
    assert res.ok is True
    assert mock_conn.last_op == "/api/getData"
    assert mock_conn.last_params["site"] == "SITE_A"


@pytest.mark.asyncio
async def test_transform_step_jmespath_and_mappings() -> None:
    step = TransformStep()
    ctx = Context(run_id="run_trans")

    input_data = [
        {"dsDetail": [{"EQP_ID": "E1", "STATUS_CD": "01"}]},
        {"dsDetail": [{"EQP_ID": "E2", "STATUS_CD": "99"}]},
    ]

    config = {
        "engine": "jmespath",
        "input": input_data,
        "expression": "[].{id: dsDetail[0].EQP_ID, status: dsDetail[0].STATUS_CD}",
        "mappings": {
            "status": {"01": "running", "99": "fault"},
        },
    }

    res = await step.execute(config, ctx)
    assert res.ok is True
    assert res.data == [
        {"id": "E1", "status": "running"},
        {"id": "E2", "status": "fault"},
    ]


@pytest.mark.asyncio
async def test_join_step() -> None:
    step = JoinStep()
    ctx = Context(run_id="run_join")

    left = [{"id": 1, "name": "Pump"}, {"id": 2, "name": "Valve"}]
    right = [{"id": 1, "status": "OK"}, {"id": 3, "status": "Warn"}]

    # Inner join
    res_inner = await step.execute({"left": left, "right": right, "on": "id", "how": "inner"}, ctx)
    assert res_inner.ok is True
    assert res_inner.data == [{"id": 1, "name": "Pump", "status": "OK"}]

    # Left join
    res_left = await step.execute({"left": left, "right": right, "on": "id", "how": "left"}, ctx)
    assert res_left.ok is True
    assert len(res_left.data) == 2


@pytest.mark.asyncio
async def test_db_upsert_and_notify_steps() -> None:
    ctx = Context(run_id="run_steps")

    upsert_step = DbUpsertStep()
    upsert_res = await upsert_step.execute(
        {"table": "equipment", "key": ["id"], "rows": [{"id": "E1"}]},
        ctx,
    )
    assert upsert_res.ok is True
    assert upsert_res.data["upserted"] == 1

    notify_step = NotifyStep()
    notify_res = await notify_step.execute(
        {"channel": "#ops", "message": "Fault alert!"},
        ctx,
    )
    assert notify_res.ok is True
    assert notify_res.data["delivered"] is True


@pytest.mark.asyncio
async def test_transform_compute_adds_fields_in_order() -> None:
    step = TransformStep()
    rows = [
        {"item_code": "A", "target_qty": "16", "onhand_qty": "6", "po_qty": "", "moq": "4", "stop": "N"},
        {"item_code": "B", "target_qty": "6", "onhand_qty": "9", "po_qty": "0", "moq": "", "stop": "Y"},
    ]
    res = await step.execute(
        {
            "input": rows,
            "expression": "@",
            "vars": {"org": "20001"},
            "compute": {
                "shortage_qty": "max(0, num(target_qty) - num(onhand_qty) - num(po_qty))",
                "order_qty": "ceil_to(shortage_qty, max(1, num(moq)))",
                "blocked": "flag(stop)",
                "action": "'OK' if shortage_qty == 0 else ('BLOCKED' if blocked else 'BUY')",
                "organization_id": "coalesce(missing_field, org)",
            },
        },
        Context(run_id="run_compute"),
    )
    assert res.ok is True
    assert [(r["shortage_qty"], r["order_qty"], r["action"], r["organization_id"]) for r in res.data] == [
        (10, 12, "BUY", "20001"),
        (0, 0, "OK", "20001"),
    ]


@pytest.mark.asyncio
async def test_transform_compute_reports_the_failing_row() -> None:
    res = await TransformStep().execute(
        {"input": [{"item_code": "A"}], "compute": {"x": "1 / 0"}},
        Context(run_id="run_compute_err"),
    )
    assert res.ok is False
    assert "compute 'x' failed for row A" in res.meta["error"]


@pytest.mark.asyncio
async def test_transform_compute_cannot_reach_python_internals() -> None:
    res = await TransformStep().execute(
        {"input": [{"item_code": "A"}], "compute": {"x": "item_code.__class__"}},
        Context(run_id="run_compute_safe"),
    )
    assert res.ok is False


class DatasetConnector:
    """Answers like a Nexacro call: several datasets per item."""

    async def call(self, operation: str, params: dict) -> Result:
        code = params["in_datasets"]["ds_Search"][0]["item"]
        return Result(
            ok=True,
            data={
                "ds_Search": [{"item": code}],
                "ds_List": [{"item": f"{code}A", "buyer": "x"}, {"item": code, "buyer": "B"}],
                "ds_Inv": [{"targetQty": "6"}],
                "ds_Summary": [{"monthAvgUsage1y": "2"}],
            },
        )


def _foreach_config(**extra: object) -> dict:
    return {
        "items": [{"code": "Q1"}, {"code": "Q2"}],
        "step": {
            "type": "call",
            "with": {"connector": "ems", "operation": "/op", "in_datasets": {"ds_Search": [{"item": "${item.code}"}]}},
        },
        **extra,
    }


@pytest.mark.asyncio
async def test_foreach_collect_rows_flattens_one_dataset() -> None:
    from opsflow.steps.foreach import ForeachStep

    ctx = Context(run_id="run_collect", connectors={"ems": DatasetConnector()})
    res = await ForeachStep().execute(_foreach_config(collect_rows="ds_List"), ctx)
    assert res.ok is True
    assert [r["item"] for r in res.data] == ["Q1A", "Q1", "Q2A", "Q2"]


@pytest.mark.asyncio
async def test_foreach_merge_first_rows_gives_one_row_per_item() -> None:
    from opsflow.steps.foreach import ForeachStep

    ctx = Context(run_id="run_merge", connectors={"ems": DatasetConnector()})
    res = await ForeachStep().execute(_foreach_config(merge_first_rows=["ds_Search", "ds_Inv", "ds_Summary"]), ctx)
    assert res.ok is True
    assert res.data == [
        {"item": "Q1", "targetQty": "6", "monthAvgUsage1y": "2"},
        {"item": "Q2", "targetQty": "6", "monthAvgUsage1y": "2"},
    ]


@pytest.mark.asyncio
async def test_transform_distinct_keeps_the_first_of_each_value() -> None:
    res = await TransformStep().execute(
        {"input": [{"c": "B", "n": 1}, {"c": "A"}, {"n": 1, "c": "B"}], "expression": "@", "distinct": True},
        Context(run_id="run_distinct"),
    )
    assert res.ok is True
    assert res.data == [{"c": "B", "n": 1}, {"c": "A"}]


@pytest.mark.asyncio
async def test_foreach_reports_progress_first_and_last() -> None:
    from opsflow.steps.foreach import ForeachStep

    seen: list[tuple[str, dict]] = []

    async def report(step_id: str, progress: dict) -> None:
        seen.append((step_id, progress))

    ctx = Context(run_id="run_progress", connectors={"ems": DatasetConnector()}, resources={"step_progress": report})
    res = await ForeachStep().execute(_foreach_config(collect_rows="ds_List", _step_id="loop"), ctx)
    assert res.ok is True
    assert seen[0] == ("loop", {"done": 0, "total": 2, "failed": 0})
    assert seen[-1] == ("loop", {"done": 2, "total": 2, "failed": 0})


@pytest.mark.asyncio
async def test_foreach_progress_failure_does_not_break_the_loop() -> None:
    from opsflow.steps.foreach import ForeachStep

    async def report(step_id: str, progress: dict) -> None:
        raise RuntimeError("db down")

    ctx = Context(run_id="run_progress_err", connectors={"ems": DatasetConnector()}, resources={"step_progress": report})
    res = await ForeachStep().execute(_foreach_config(collect_rows="ds_List", _step_id="loop"), ctx)
    assert res.ok is True
    assert len(res.data) == 4
