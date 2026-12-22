"""Connector ``auth: {type: ems}``: one EMS session for the whole service (docs/ems-access-plan.md).

Logins are faked (ems-auth tests the SSO / common.login.login flow itself); EMS services are mocked
with respx.
"""

import asyncio
import json
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
import requests
import respx
from ems_auth import EmsSession, LoginError, calls
from ems_auth.testing import ALICE

from opsflow import call_log
from opsflow.connectors.nexacro.connector import NexacroConnector
from opsflow.connectors.nexacro.ems_session import (
    SharedEmsSession,
    _build,
    get_ems_session,
    reset_ems_sessions,
    set_ems_session,
)
from opsflow.core.logger import dev_log_workflow_finish, dev_log_workflow_start
from opsflow.metrics import GLOBAL_METRICS

FIXTURES_DIR = Path(__file__).parent / "fixtures"
BASE = "https://ems.company.local"
OP = "/eqp/selectEqpList.do"
LOGIN_PAGE = "<!DOCTYPE html><html><body><form action='/sso-login.form'></form></body></html>"


def fixture(name: str) -> str:
    return (FIXTURES_DIR / name).read_text(encoding="utf-8")


class FakeLogin:
    """Counts logins; fails while ``errors`` holds codes. Session cookie: s<n>."""

    def __init__(self, *errors: str) -> None:
        self.errors = list(errors)
        self.calls = 0

    def __call__(self) -> tuple[requests.Session, object]:
        self.calls += 1
        if self.errors:
            raise LoginError(self.errors.pop(0), "nobody is logged in to SSO", status_code=401,
                             step="sso_token")
        session = requests.Session()
        session.cookies.set("JSESSIONID", f"s{self.calls}", domain="ems.company.local", path="/")
        return session, ALICE


@pytest.fixture
def login() -> Iterator[FakeLogin]:
    fake = FakeLogin()
    set_ems_session(BASE, SharedEmsSession(BASE, EmsSession(fake), max_concurrent=2))  # type: ignore[arg-type]
    yield fake
    reset_ems_sessions()


def connector() -> NexacroConnector:
    return NexacroConnector(name="ems", base_url=BASE, allowed_services=[OP], auth={"type": "ems"})


async def call(conn: NexacroConnector) -> object:
    try:
        return await conn.call(OP, params={})
    finally:
        await conn.close()


@pytest.mark.contract
@respx.mock
async def test_runs_share_one_login(login: FakeLogin) -> None:
    route = respx.post(f"{BASE}{OP}").respond(200, text=fixture("nexacro_list_response.xml"))
    for _ in range(3):  # three runs, each with its own connector
        result = await call(connector())
        assert result.ok is True  # type: ignore[attr-defined]
    assert login.calls == 1
    assert [r.request.headers["Cookie"] for r in route.calls] == ["JSESSIONID=s1"] * 3


@pytest.mark.contract
@respx.mock
async def test_concurrent_runs_share_one_login(login: FakeLogin) -> None:
    respx.post(f"{BASE}{OP}").respond(200, text=fixture("nexacro_list_response.xml"))
    results = await asyncio.gather(*(call(connector()) for _ in range(6)))
    assert all(r.ok for r in results)  # type: ignore[attr-defined]
    assert login.calls == 1


@pytest.mark.contract
@respx.mock
async def test_rejected_session_is_renewed_once(login: FakeLogin) -> None:
    route = respx.post(f"{BASE}{OP}")
    route.side_effect = lambda request: (
        httpx.Response(200, text=fixture("nexacro_list_response.xml"))
        if request.headers.get("Cookie") == "JSESSIONID=s2"
        else httpx.Response(200, text=LOGIN_PAGE)
    )
    result = await call(connector())
    assert result.ok is True  # type: ignore[attr-defined]
    assert login.calls == 2
    assert [r.request.headers["Cookie"] for r in route.calls] == ["JSESSIONID=s1", "JSESSIONID=s2"]
    assert 'opsflow_session_relogins_total{connector="ems"}' in GLOBAL_METRICS.render_prometheus_text()

    # The next run uses the renewed session.
    assert (await call(connector())).ok is True  # type: ignore[attr-defined]
    assert login.calls == 2


@pytest.mark.contract
@respx.mock
async def test_still_rejected_after_renewal_is_not_logged_in(login: FakeLogin) -> None:
    route = respx.post(f"{BASE}{OP}").respond(200, text=LOGIN_PAGE)
    result = await call(connector())
    assert result.ok is False  # type: ignore[attr-defined]
    assert result.error.code == "NOT_LOGGED_IN"  # type: ignore[attr-defined]
    assert route.call_count == 2 and login.calls == 2


@pytest.mark.contract
@respx.mock
async def test_failed_login_backs_off_without_calling_ems() -> None:
    fake = FakeLogin("SSO_NOT_LOGGED_IN")
    set_ems_session(BASE, SharedEmsSession(BASE, EmsSession(fake), max_concurrent=2))  # type: ignore[arg-type]
    route = respx.post(f"{BASE}{OP}").respond(200, text=fixture("nexacro_list_response.xml"))
    try:
        first = await call(connector())
        second = await call(connector())
    finally:
        reset_ems_sessions()
    assert (first.error.kind, first.error.code, first.error.retryable) == (  # type: ignore[attr-defined]
        "auth", "SSO_NOT_LOGGED_IN", False)
    assert second.error.code == "EMS_LOGIN_BACKOFF"  # type: ignore[attr-defined]
    assert fake.calls == 1
    assert route.called is False


def test_session_settings_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("OPSFLOW_EMS_AUTH_MODE", raising=False)
    # How web users log in: not the engine's concern.
    monkeypatch.setenv("PROCUREMENT_API_AUTH_MODE", "sso,windows")
    monkeypatch.setenv("OPSFLOW_EMS_MAX_CONCURRENT", "2")
    monkeypatch.delenv("OPSFLOW_ENV", raising=False)
    reset_ems_sessions()
    try:
        shared = get_ems_session(BASE + "/")
        assert get_ems_session(BASE) is shared
        assert shared.status()["mode"] == "sso"
        assert shared.max_concurrent == 2
    finally:
        reset_ems_sessions()

    # The dev login is gone.
    monkeypatch.setenv("OPSFLOW_EMS_AUTH_MODE", "dev")
    with pytest.raises(RuntimeError, match="only SSO"):
        _build(BASE)
    monkeypatch.delenv("OPSFLOW_EMS_AUTH_MODE")

    # Production: real EMS and SSO only.
    monkeypatch.setenv("OPSFLOW_ENV", "production")
    monkeypatch.setenv("EDMS_SSO_HOST", "http://im.example.corp:8088")
    monkeypatch.setenv("EDMS_WS_AGENT_URL", "ws://127.0.0.1:28083/")
    with pytest.raises(RuntimeError, match="EMS_BASE_URL point at ems-simulation"):
        _build("http://127.0.0.1:9000")
    assert _build("http://ems.example.corp").status()["mode"] == "sso"


def test_ems_auth_calls_go_to_the_call_log(tmp_path: Path) -> None:
    path = call_log.configure(tmp_path)
    assert path is not None
    dev_log_workflow_start("employee-directory", "run-7", {})
    try:
        calls.record("sso_agent", "sso_token", ok=True, since=calls.started())
    finally:
        dev_log_workflow_finish("employee-directory", "run-7", "success", 1)
        call_log.configure(None)
    line = json.loads(path.read_text(encoding="utf-8").splitlines()[-1])
    assert (line["service"], line["system"], line["step"]) == ("ops-workflow", "sso_agent", "sso_token")
    assert (line["purpose"], line["run"]) == ("workflow:employee-directory", "run-7")
    # Off again: ems-auth no longer writes to the closed log.
    calls.record("sso_agent", "sso_token", ok=True, since=calls.started())


async def test_session_api_logs_in_and_shows_no_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    from opsflow.api.main import create_app

    monkeypatch.setenv("EMS_BASE_URL", BASE)
    fake = FakeLogin()
    set_ems_session(BASE, SharedEmsSession(BASE, EmsSession(fake), max_concurrent=2))  # type: ignore[arg-type]
    transport = httpx.ASGITransport(app=create_app())
    headers = {"X-API-Key": "admin_key"}
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as api:
            assert (await api.get("/api/v1/auth/ems/session")).status_code == 401
            first = (await api.post("/api/v1/auth/ems/session/login", headers=headers)).json()
            again = (await api.post("/api/v1/auth/ems/session/login", headers=headers)).json()
            status = (await api.get("/api/v1/auth/ems/session", headers=headers)).json()
    finally:
        reset_ems_sessions()
    assert first["ok"] is True and first["logins"] == 1
    assert again["logins"] == 1 and fake.calls == 1  # reused, not logged in again
    assert status["sessions"][0]["logged_in"] is True
    text = json.dumps([first, status])
    assert "s1" not in text and ALICE.sso_id not in text
