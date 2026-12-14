"""Operations area (/api/v1/ops): super admins only, through procurement-api's own ops-workflow key."""

from collections.abc import Callable, Iterator
from dataclasses import replace

import httpx
import pytest
from fastapi.testclient import TestClient

from procurement_api.api.main import create_app
from procurement_api.auth import permissions as perms
from procurement_api.auth.authenticator import Authenticator
from procurement_api.ops_console import OpsConsole
from procurement_api.settings import DEV_DEFAULT_OPSFLOW_ADMIN_KEY, Settings, load_settings
from tests.fakes import SimSso, sso_login
from tests.test_users_api import fake_ems

ENGINE = "http://engine"
RUN = {"run_id": "r1", "workflow_name": "wf", "status": "running", "inputs": {"codes": ["A"]},
       "outputs": {}, "created_at": "2026-01-01T00:00:00+00:00"}
READ_ROUTES = ["/health", "/workflows", "/runs", "/runs/r1", "/runs/r1/steps", "/runs/r1/logs",
               "/runs/r1/approvals"]


class FakeEngine:
    """ops-workflow's operator API, as far as the tests need it."""

    def __init__(self) -> None:
        self.seen: list[httpx.Request] = []
        self.answers: dict[str, httpx.Response] = {}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.seen.append(request)
        path = request.url.path
        if path in self.answers:
            return self.answers[path]
        routes: dict[str, Callable[[], httpx.Response]] = {
            "/health": lambda: httpx.Response(200, json={"status": "ok"}),
            "/api/v1/workflows": lambda: httpx.Response(200, json=[
                {"name": "wf", "version": "1", "trigger_type": "manual",
                 "inputs": {"codes": {"type": "list", "default": ["A"]}}}]),
            "/api/v1/runs": lambda: httpx.Response(200, json={"items": [RUN], "total": 1,
                                                              "limit": 50, "offset": 0}),
            "/api/v1/runs/r1": lambda: httpx.Response(200, json=RUN),
            "/api/v1/runs/r1/steps": lambda: httpx.Response(200, json=[
                {"step_id": "s1", "status": "running", "attempt": 1, "latency_ms": 5,
                 "outputs": {"rows": [1, 2]}, "progress": {"done": 1, "total": 2, "failed": 0}}]),
            "/api/v1/runs/r1/logs": lambda: httpx.Response(200, text="line 1\nline 2"),
            "/api/v1/runs/r1/approvals": lambda: httpx.Response(200, json={
                "run_id": "r1", "status": "running", "pending": [], "decisions": {}}),
        }
        answer = routes.get(path)
        return answer() if answer else httpx.Response(404, json={"detail": f"no route {path}"})


@pytest.fixture
def engine() -> FakeEngine:
    return FakeEngine()


def make_client(settings: Settings, engine: FakeEngine, key: str = "ops-key") -> TestClient:
    cfg = replace(settings, super_admins=("boss01",))
    app = create_app(cfg, Authenticator(cfg.auth, sso=SimSso(), ems=fake_ems))
    app.state.ops_console = OpsConsole(ENGINE, key, transport=httpx.MockTransport(engine))
    return TestClient(app)


@pytest.fixture
def client(settings: Settings, migrated: str, engine: FakeEngine) -> Iterator[TestClient]:
    with make_client(settings, engine) as c:
        yield c


def login(c: TestClient, name: str) -> dict[str, str]:
    res = sso_login(c, name)
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


def test_ops_permissions_belong_to_super_admins_only() -> None:
    for name in ("ops.read", "ops.run", "ops.database"):
        assert perms.roles_with(name) == ()
        assert perms.scope_of(perms.ADMIN, name) is None
        assert perms.scope_of(perms.VIEWER, name, super_admin=True) == perms.ALL


@pytest.mark.parametrize("route", READ_ROUTES)
def test_not_a_super_admin_gets_403(client: TestClient, engine: FakeEngine, route: str) -> None:
    res = client.get(f"/api/v1/ops{route}", headers=login(client, "alice01"))
    assert res.status_code == 403
    assert res.json()["code"] == "PERMISSION_DENIED"
    assert engine.seen == []


def test_signed_out_gets_401(client: TestClient) -> None:
    assert client.get("/api/v1/ops/runs").status_code == 401


def test_super_admin_reads_through_the_server_key(client: TestClient, engine: FakeEngine) -> None:
    h = login(client, "boss01")
    assert client.get("/api/v1/ops/health", headers=h).json() == {"status": "ok", "detail": ""}
    workflows = client.get("/api/v1/ops/workflows", headers=h).json()
    assert workflows[0]["inputs"]["codes"]["default"] == ["A"]
    runs = client.get("/api/v1/ops/runs?status=running&limit=10", headers=h).json()
    assert runs["items"][0]["run_id"] == "r1" and runs["items"][0]["actor_id"] == ""
    assert client.get("/api/v1/ops/runs/r1", headers=h).json()["inputs"] == {"codes": ["A"]}
    steps = client.get("/api/v1/ops/runs/r1/steps", headers=h).json()
    assert steps[0]["progress"] == {"done": 1, "total": 2, "failed": 0}
    logs = client.get("/api/v1/ops/runs/r1/logs", headers=h)
    assert logs.text == "line 1\nline 2" and logs.headers["content-type"].startswith("text/plain")
    assert client.get("/api/v1/ops/runs/r1/approvals", headers=h).json()["pending"] == []

    assert {r.headers["X-API-Key"] for r in engine.seen} == {"ops-key"}
    listing = next(r for r in engine.seen if r.url.path == "/api/v1/runs")
    assert dict(listing.url.params) == {"status": "running", "limit": "10", "offset": "0"}


def test_missing_key_answers_503(settings: Settings, migrated: str, engine: FakeEngine) -> None:
    with make_client(settings, engine, key="") as c:
        res = c.get("/api/v1/ops/runs", headers=login(c, "boss01"))
    assert res.status_code == 503
    assert res.json()["code"] == "OPS_CONSOLE_NOT_CONFIGURED"
    assert engine.seen == []


@pytest.mark.parametrize(("engine_status", "status", "code"), [
    (404, 404, "OPS_NOT_FOUND"),
    (401, 502, "OPSFLOW_FORBIDDEN"),
    (500, 502, "OPSFLOW_ERROR"),
])
def test_engine_errors_are_mapped(client: TestClient, engine: FakeEngine, engine_status: int,
                                  status: int, code: str) -> None:
    engine.answers["/api/v1/runs/r1"] = httpx.Response(engine_status, json={"detail": "engine says no"})
    res = client.get("/api/v1/ops/runs/r1", headers=login(client, "boss01"))
    assert (res.status_code, res.json()["code"]) == (status, code)


def test_engine_down(settings: Settings, migrated: str) -> None:
    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    with make_client(settings, FakeEngine()) as c:
        c.app.state.ops_console = OpsConsole(ENGINE, "k", transport=httpx.MockTransport(down))  # type: ignore[attr-defined]
        h = login(c, "boss01")
        assert c.get("/api/v1/ops/health", headers=h).json()["status"] == "unreachable"
        res = c.get("/api/v1/ops/runs", headers=h)
    assert (res.status_code, res.json()["code"]) == (503, "OPSFLOW_UNAVAILABLE")


def test_missing_log_is_empty(client: TestClient, engine: FakeEngine) -> None:
    engine.answers["/api/v1/runs/r1/logs"] = httpx.Response(404, json={"detail": "no log"})
    res = client.get("/api/v1/ops/runs/r1/logs", headers=login(client, "boss01"))
    assert (res.status_code, res.text) == (200, "")


def test_bad_run_id_never_reaches_the_engine(client: TestClient, engine: FakeEngine) -> None:
    res = client.get("/api/v1/ops/runs/a.b", headers=login(client, "boss01"))
    assert res.status_code == 422
    assert engine.seen == []


def test_admin_key_setting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("PROCUREMENT_API_OPSFLOW_ADMIN_KEY", raising=False)
    monkeypatch.setenv("PROCUREMENT_API_ENV", "test")
    assert load_settings().opsflow.admin_api_key == ""
    monkeypatch.setenv("PROCUREMENT_API_ENV", "development")
    assert load_settings().opsflow.admin_api_key == DEV_DEFAULT_OPSFLOW_ADMIN_KEY
    monkeypatch.setenv("PROCUREMENT_API_OPSFLOW_ADMIN_KEY", "secret-ops")
    assert load_settings().opsflow.admin_api_key == "secret-ops"
