"""Tests for EngineRuntime: run lifecycle, cancellation, approvals, publishing and webhooks."""

import asyncio
from pathlib import Path
from typing import Any

import httpx
import pytest
from httpx import ASGITransport

from opsflow.api.main import create_app
from opsflow.api.routes import workflows as wf_routes
from opsflow.connectors.registry import register_connector
from opsflow.core.models import Result, WorkflowDefinition
from opsflow.read_models.storage import ReadModelStorage
from opsflow.runtime import EngineRuntime
from opsflow.settings import Settings
from opsflow.store.repository import RunRepository

CALLS: dict[str, int] = {}


@register_connector("fake_test")
class FakeConnector:
    """In-memory connector: base_url encodes the per-call delay (fake://<seconds>)."""

    def __init__(self, name: str, base_url: str = "fake://0", **_: Any) -> None:
        self.name = name
        self.delay = float(base_url.split("://", 1)[1] or 0)
        self.closed = False

    async def authenticate(self) -> None:
        return None

    async def call(self, operation: str, params: dict[str, Any]) -> Result:
        CALLS[operation] = CALLS.get(operation, 0) + 1
        await asyncio.sleep(self.delay)
        rows = params.get("params", {}).get("rows") or [{"code": "A", "qty": 1}]
        return Result(ok=True, data={"rows": rows})

    async def health_check(self) -> bool:
        return True

    async def close(self) -> None:
        self.closed = True


def make_workflow(name: str, delay: float = 0.0, *, with_approval: bool = False, **publish: Any) -> WorkflowDefinition:
    steps: list[dict[str, Any]] = [
        {
            "id": "fetch",
            "type": "call",
            "with": {"connector": "fake", "operation": f"{name}.op", "params": {"rows": "${inputs.rows}"}},
            "outputs": {"rows": "$.rows"},
        }
    ]
    last = "fetch"
    if with_approval:
        steps.append(
            {
                "id": "gate",
                "type": "approval",
                "needs": ["fetch"],
                "with": {"assignees": ["approver"], "timeout": "1h"},
            }
        )
        last = "gate"
    steps.append(
        {
            "id": "store",
            "type": "db_upsert",
            "needs": [last],
            "with": {"table": f"{name}_upserted", "key": ["code"], "rows": "${steps.fetch.outputs.rows}"},
        }
    )
    return WorkflowDefinition.model_validate(
        {
            "version": "1.0",
            "name": name,
            "trigger": {"type": "manual"},
            "inputs": {"rows": {"type": "list", "default": [{"code": "A", "qty": 1}]}},
            "connectors": {"fake": {"type": "fake_test", "base_url": f"fake://{delay}"}},
            "steps": steps,
            "publish": {"dataset": f"{name}_ds", "source": "${steps.fetch.outputs.rows}", **publish},
        }
    )


@pytest.fixture
async def runtime(tmp_path: Path) -> Any:
    repo = RunRepository(f"sqlite+aiosqlite:///{tmp_path / 'rt.db'}")
    await repo.init_db()
    storage = ReadModelStorage(repo)
    await storage.init_tables()
    registry: dict[str, WorkflowDefinition] = {}
    rt = EngineRuntime(
        repo,
        storage,
        registry,
        Settings(enable_cron=False, approval_sweep_interval_sec=0, workflows_dir=tmp_path),
    )
    await rt.start()
    yield rt
    await rt.shutdown()
    await repo.engine.dispose()


async def test_wait_timeout_does_not_rerun(runtime: EngineRuntime) -> None:
    wf = make_workflow("slowwf", delay=0.4)
    runtime.registry[wf.name] = wf
    CALLS.pop("slowwf.op", None)

    run_id = await runtime.start_run(wf, {})
    status = await runtime.wait_for(run_id, 0.05)
    assert status in ("pending", "running")
    final = await runtime.wait_for(run_id, 5)
    assert final == "success"
    assert CALLS["slowwf.op"] == 1, "run must execute exactly once"


async def test_cancel_stops_active_run(runtime: EngineRuntime) -> None:
    wf = make_workflow("cancelwf", delay=5)
    runtime.registry[wf.name] = wf
    run_id = await runtime.start_run(wf, {})
    # Cancel once the step is running (a fixed short sleep raced with the step start).
    for _ in range(100):
        if any(s.step_id == "fetch" for s in await runtime.repository.get_step_runs(run_id)):
            break
        await asyncio.sleep(0.05)
    assert await runtime.cancel(run_id) is True
    rec = await runtime.repository.get_run(run_id)
    assert rec is not None and rec.status == "cancelled"
    steps = {s.step_id: s.status for s in await runtime.repository.get_step_runs(run_id)}
    assert steps.get("fetch") == "cancelled"


async def test_publish_snapshot_replaces_dataset(runtime: EngineRuntime) -> None:
    wf = make_workflow("snapwf")
    runtime.registry[wf.name] = wf
    r1 = await runtime.start_run(wf, {"rows": [{"code": "A"}, {"code": "B"}]})
    assert await runtime.wait_for(r1, 5) == "success"
    r2 = await runtime.start_run(wf, {"rows": [{"code": "C"}]})
    assert await runtime.wait_for(r2, 5) == "success"

    items, _cursor, count = await runtime.read_models.query_dataset("snapwf_ds")
    assert count == 1
    assert items[0]["code"] == "C"
    assert items[0]["_source_run_id"] == r2


async def test_publish_upsert_and_db_upsert_merge_by_key(runtime: EngineRuntime) -> None:
    wf = make_workflow("upwf", mode="upsert", key=["code"])
    runtime.registry[wf.name] = wf
    r1 = await runtime.start_run(wf, {"rows": [{"code": "A", "qty": 1}, {"code": "B", "qty": 2}]})
    assert await runtime.wait_for(r1, 5) == "success"
    r2 = await runtime.start_run(wf, {"rows": [{"code": "A", "qty": 10}]})
    assert await runtime.wait_for(r2, 5) == "success"

    for ds in ("upwf_ds", "upwf_upserted"):
        items, _c, count = await runtime.read_models.query_dataset(ds)
        by_code = {i["code"]: i for i in items}
        assert count == 2, ds
        assert by_code["A"]["qty"] == 10
        assert by_code["B"]["qty"] == 2


async def test_approval_wait_and_resume(runtime: EngineRuntime) -> None:
    wf = make_workflow("apprwf", with_approval=True)
    runtime.registry[wf.name] = wf
    CALLS.pop("apprwf.op", None)

    run_id = await runtime.start_run(wf, {"approval_decision": "approve"})
    assert await runtime.wait_for(run_id, 5) == "waiting_approval"
    steps = {s.step_id: s.status for s in await runtime.repository.get_step_runs(run_id)}
    assert steps["gate"] == "waiting_approval"
    assert "store" not in steps

    await runtime.decide_approval(run_id, "gate", "approve", "approver", "ok")
    assert await runtime.wait_for(run_id, 5) == "success"
    assert CALLS["apprwf.op"] == 1, "successful steps must not be re-executed on resume"
    steps = {s.step_id: s.status for s in await runtime.repository.get_step_runs(run_id)}
    assert steps == {"fetch": "success", "gate": "success", "store": "success"}


async def test_approval_reject_fails_run(runtime: EngineRuntime) -> None:
    wf = make_workflow("rejwf", with_approval=True)
    runtime.registry[wf.name] = wf
    run_id = await runtime.start_run(wf, {})
    assert await runtime.wait_for(run_id, 5) == "waiting_approval"
    await runtime.decide_approval(run_id, "gate", "reject", "approver", "no budget")
    assert await runtime.wait_for(run_id, 5) == "failed"


async def test_interrupted_runs_are_marked_failed(tmp_path: Path) -> None:
    repo = RunRepository(f"sqlite+aiosqlite:///{tmp_path / 'crash.db'}")
    await repo.init_db()
    await repo.create_run("run_stale", "x", {})
    await repo.update_run_status("run_stale", "running")
    storage = ReadModelStorage(repo)
    await storage.init_tables()
    rt = EngineRuntime(repo, storage, {}, Settings(enable_cron=False, approval_sweep_interval_sec=0))
    await rt.start()
    rec = await repo.get_run("run_stale")
    assert rec is not None and rec.status == "failed"
    await rt.shutdown()
    await repo.engine.dispose()


async def test_webhook_events_delivered(runtime: EngineRuntime, monkeypatch: pytest.MonkeyPatch) -> None:
    delivered: list[tuple[str, str]] = []

    async def fake_deliver(event: dict[str, Any], subscription: dict[str, Any], **_: Any) -> bool:
        delivered.append((event["type"], subscription["id"]))
        return True

    monkeypatch.setattr(runtime._webhooks, "deliver", fake_deliver)
    sub = await runtime.repository.add_webhook_subscription("c1", "http://hook.test/x", ["run.succeeded"], "s")
    wf = make_workflow("hookwf")
    runtime.registry[wf.name] = wf
    run_id = await runtime.start_run(wf, {})
    assert await runtime.wait_for(run_id, 5) == "success"
    for _ in range(50):
        if delivered:
            break
        await asyncio.sleep(0.02)
    assert delivered == [("run.succeeded", sub.id)]


async def test_cron_jobs_registered_on_load(tmp_path: Path) -> None:
    (tmp_path / "cronwf.yml").write_text(
        'version: "1.0"\nname: cronwf\ntrigger:\n  type: cron\n  cron: "*/5 * * * *"\n'
        "steps:\n  - id: s1\n    type: transform\n    with:\n      expression: \"1\"\n",
        encoding="utf-8",
    )
    repo = RunRepository(f"sqlite+aiosqlite:///{tmp_path / 'cron.db'}")
    await repo.init_db()
    storage = ReadModelStorage(repo)
    await storage.init_tables()
    rt = EngineRuntime(repo, storage, {}, Settings(enable_cron=True, approval_sweep_interval_sec=0, workflows_dir=tmp_path))
    await rt.start()
    loaded, errors = rt.load_workflows()
    assert not errors, errors
    assert [j["id"] for j in rt.scheduled_jobs()] == ["cron_cronwf"]
    await rt.shutdown()
    await repo.engine.dispose()


# ----------------------------------------------------------------------- API level
@pytest.fixture
async def api(tmp_path: Path) -> Any:
    repo = RunRepository(f"sqlite+aiosqlite:///{tmp_path / 'api.db'}")
    await repo.init_db()
    storage = ReadModelStorage(repo)
    await storage.init_tables()
    wf_routes.APP_REPO = repo
    wf_routes.APP_READ_MODELS = storage
    wf_routes.APP_RUNTIME = None
    wf_routes.WORKFLOW_REGISTRY.clear()
    wf = make_workflow("apiwf", with_approval=True)
    wf_routes.WORKFLOW_REGISTRY[wf.name] = wf
    transport = ASGITransport(app=create_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
        yield client
    if wf_routes.APP_RUNTIME is not None:
        await wf_routes.APP_RUNTIME.shutdown()
        wf_routes.APP_RUNTIME = None
    wf_routes.WORKFLOW_REGISTRY.clear()
    await repo.engine.dispose()


async def test_api_approval_flow_and_scopes(api: httpx.AsyncClient) -> None:
    from opsflow.api.auth import register_api_key, revoke_api_key

    op = {"X-API-Key": "test_api_key"}
    res = await api.post("/api/v1/workflows/apiwf/runs?wait=5", headers=op, json={"inputs": {}})
    assert res.status_code == 202
    run_id = res.json()["run_id"]
    assert res.json()["status"] == "waiting_approval"

    pending = (await api.get(f"/api/v1/runs/{run_id}/approvals", headers=op)).json()
    assert [p["step_id"] for p in pending["pending"]] == ["gate"]
    assert pending["pending"][0]["assignees"] == ["approver"]

    # test_client is not an assignee -> 403
    res = await api.post(f"/api/v1/runs/{run_id}/approvals/gate", headers=op, json={"decision": "approve"})
    assert res.status_code == 403

    register_api_key("approver_key", "approver", {"approvals:decide", "runs:read"})
    try:
        res = await api.post(
            f"/api/v1/runs/{run_id}/approvals/gate",
            headers={"X-API-Key": "approver_key"},
            json={"decision": "approve", "comment": "ok"},
        )
        assert res.status_code == 202
        assert wf_routes.APP_RUNTIME is not None
        assert await wf_routes.APP_RUNTIME.wait_for(run_id, 5) == "success"
        res = await api.get(f"/api/v1/runs/{run_id}/approvals", headers=op)
        assert res.json()["decisions"]["gate"]["by"] == "approver"
    finally:
        revoke_api_key("approver_key")


async def test_api_scope_enforcement(api: httpx.AsyncClient) -> None:
    from opsflow.api.auth import register_api_key, revoke_api_key

    register_api_key("reader_key", "reader", {"runs:read", "workflows:read"})
    try:
        hdr = {"X-API-Key": "reader_key"}
        assert (await api.post("/api/v1/workflows/reload", headers=hdr)).status_code == 403
        assert (await api.delete("/api/v1/runs", headers=hdr)).status_code == 403
        assert (await api.get("/api/v1/database/tables", headers=hdr)).status_code == 403
        assert (await api.get("/api/v1/webhooks/subscriptions", headers=hdr)).status_code == 403
        assert (await api.get("/api/v1/auth/edms/status", headers=hdr)).status_code == 403
        assert (await api.get("/api/v1/auth/edms/status")).status_code == 401
    finally:
        revoke_api_key("reader_key")


async def test_api_rejects_invalid_run_id(api: httpx.AsyncClient) -> None:
    res = await api.get("/api/v1/runs/..%2Fsecret/logs", headers={"X-API-Key": "test_api_key"})
    assert res.status_code in (404, 422)


async def test_api_reserved_inputs_are_stripped(api: httpx.AsyncClient) -> None:
    res = await api.post(
        "/api/v1/workflows/apiwf/runs",
        headers={"X-API-Key": "test_api_key"},
        json={"inputs": {"_log_file": "/tmp/pwn.log", "approvals": {"gate": {"decision": "approve"}}}},
    )
    run_id = res.json()["run_id"]
    rec = await wf_routes.get_repository().get_run(run_id)
    assert rec is not None
    assert "_log_file" not in rec.inputs and "approvals" not in rec.inputs


async def test_api_run_records_who_started_it(api: httpx.AsyncClient) -> None:
    op = {"X-API-Key": "test_api_key"}
    context = {"actor_id": "alice01", "actor_name": "VH000002 Alice Nguyen",
               "action": "Look up items in EMS", "screen": "/qcode"}
    res = await api.post("/api/v1/workflows/apiwf/runs", headers=op,
                         json={"inputs": {}, "context": context})
    run_id = res.json()["run_id"]
    await api.post("/api/v1/workflows/apiwf/runs", headers=op, json={"inputs": {}})

    run = (await api.get(f"/api/v1/runs/{run_id}", headers=op)).json()
    assert {k: run[k] for k in context} == context
    assert (run["trigger"], run["consumer_id"]) == ("api", "test_client")

    listed = (await api.get("/api/v1/runs?actor=alice", headers=op)).json()
    assert [r["run_id"] for r in listed["items"]] == [run_id]
    assert (await api.get("/api/v1/runs?trigger=api", headers=op)).json()["total"] == 2
