"""Operations actions (/api/v1/ops, ops.run): super admins only; the user, never the body, decides."""

import json
from collections.abc import Iterator

import httpx
import pytest
from fastapi.testclient import TestClient

from procurement_api.settings import Settings
from tests.test_ops_api import FakeEngine, login, make_client

ACTIONS = [
    ("POST", "/workflows/reload", None),
    ("POST", "/workflows/wf/runs", {"inputs": {}}),
    ("POST", "/runs/r1/replay", {}),
    ("POST", "/runs/r1/cancel", None),
    ("POST", "/runs/r1/approvals/gate", {"decision": "approve"}),
    ("DELETE", "/runs/r1/logs", None),
    ("DELETE", "/runs/r1", None),
    ("DELETE", "/runs", None),
]


class ActingEngine(FakeEngine):
    """Answers the engine's write routes the way ops-workflow does."""

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.method == "GET":
            return super().__call__(request)
        self.seen.append(request)
        path = request.url.path
        if path in self.answers:
            return self.answers[path]
        if path.endswith("/runs") and request.method == "POST":
            return httpx.Response(202, json={"run_id": "r9", "workflow_name": "wf", "status": "pending",
                                             "created_at": "2026-01-01T00:00:00+00:00"})
        if path.endswith("/replay"):
            return httpx.Response(202, json={"run_id": "r1", "workflow_name": "wf", "status": "pending"})
        if "/approvals/" in path:
            return httpx.Response(202, json={"run_id": "r1", "step_id": "gate", "decision": "approve",
                                             "decided_by": "procurement-api", "status": "resumed"})
        if path.endswith("/reload"):
            return httpx.Response(200, json={"status": "ok", "message": "2 loaded", "count": 2,
                                             "workflows": ["a", "b"], "errors": [], "scheduled_jobs": []})
        if path == "/api/v1/runs":
            return httpx.Response(200, json={"status": "cleared", "deleted_count": 3, "deleted_logs_count": 2})
        return httpx.Response(200, json={"run_id": "r1", "status": "cancelled", "message": "done"})


@pytest.fixture
def engine() -> ActingEngine:
    return ActingEngine()


@pytest.fixture
def client(settings: Settings, migrated: str, engine: ActingEngine) -> Iterator[TestClient]:
    with make_client(settings, engine) as c:
        yield c


def body_of(request: httpx.Request) -> dict[str, object]:
    return json.loads(request.content or b"{}")


@pytest.mark.parametrize(("method", "path", "body"), ACTIONS)
def test_actions_need_a_super_admin(client: TestClient, engine: ActingEngine, method: str, path: str,
                                    body: dict[str, object] | None) -> None:
    res = client.request(method, f"/api/v1/ops{path}", headers=login(client, "alice01"), json=body)
    assert (res.status_code, res.json()["code"]) == (403, "PERMISSION_DENIED")
    assert engine.seen == []


@pytest.mark.parametrize(("method", "path", "body"), ACTIONS)
def test_super_admin_may_act(client: TestClient, engine: ActingEngine, method: str, path: str,
                             body: dict[str, object] | None) -> None:
    res = client.request(method, f"/api/v1/ops{path}", headers=login(client, "boss01"), json=body)
    assert res.status_code in (200, 202), res.text
    assert engine.seen[-1].method == method
    assert engine.seen[-1].headers["X-API-Key"] == "ops-key"


def test_start_passes_inputs_key_and_who_asked(client: TestClient, engine: ActingEngine) -> None:
    res = client.post("/api/v1/ops/workflows/wf/runs", headers={**login(client, "boss01"), "Idempotency-Key": "k1"},
                      json={"inputs": {"codes": ["A"], "n": 2}})
    assert res.status_code == 202 and res.json()["run_id"] == "r9"
    sent = engine.seen[-1]
    assert sent.headers["Idempotency-Key"] == "k1"
    body = body_of(sent)
    assert body["inputs"] == {"codes": ["A"], "n": 2} and body["idempotency_key"] == "k1"
    assert body["context"]["actor_id"] == "VH000001"  # type: ignore[index]


def test_approval_is_decided_by_the_logged_in_user(client: TestClient, engine: ActingEngine) -> None:
    res = client.post("/api/v1/ops/runs/r1/approvals/gate", headers=login(client, "boss01"),
                      json={"decision": "reject", "comment": "wrong site", "by": "someone-else"})
    assert res.status_code == 200, res.text
    assert res.json()["decided_by"] == "VH000001"
    sent = body_of(engine.seen[-1])
    assert set(sent) == {"decision", "comment"}
    assert sent["decision"] == "reject"
    assert str(sent["comment"]).endswith("(boss01): wrong site")
    assert "someone-else" not in json.dumps(sent)


def test_bad_decision_never_reaches_the_engine(client: TestClient, engine: ActingEngine) -> None:
    res = client.post("/api/v1/ops/runs/r1/approvals/gate", headers=login(client, "boss01"), json={"decision": "maybe"})
    assert res.status_code == 422 and engine.seen == []


def test_conflict_is_passed_on(client: TestClient, engine: ActingEngine) -> None:
    engine.answers["/api/v1/runs/r1/replay"] = httpx.Response(409, json={"detail": "Run 'r1' is still active"})
    res = client.post("/api/v1/ops/runs/r1/replay", headers=login(client, "boss01"), json={})
    assert res.status_code == 409
    assert res.json()["code"] == "OPS_CONFLICT" and "still active" in res.json()["detail"]


def test_delete_all_reports_counts(client: TestClient) -> None:
    res = client.delete("/api/v1/ops/runs", headers=login(client, "boss01"))
    assert res.json()["deleted_count"] == 3 and res.json()["deleted_logs_count"] == 2
