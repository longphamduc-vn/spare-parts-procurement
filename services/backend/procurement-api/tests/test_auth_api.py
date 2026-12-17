import asyncio
from collections.abc import Iterator
from dataclasses import replace
from datetime import timedelta

import pytest
import requests
from ems_auth.ems import EmsUser
from ems_auth.errors import LoginError
from ems_auth.sso import SsoClient, SsoResult
from fastapi.testclient import TestClient
from sqlalchemy import update

from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.db import create_engine, utcnow
from procurement_api.models import UserSession
from procurement_api.settings import AuthSettings, Settings, load_settings
from tests.conftest import ADMIN_KEY
from tests.fakes import ALICE, AUTH, SimSso, sso_login


def fake_ems(_session: requests.Session, _settings: AuthSettings, sso_id: str) -> EmsUser:
    if sso_id != "alice01":
        raise LoginError("EMS_USER_NOT_FOUND", "no such user", status_code=401, step="ems_login")
    return ALICE


class FakeSso(SsoClient):
    def __init__(self, error: LoginError | None = None) -> None:
        super().__init__(AUTH)
        self.error = error

    def login(  # type: ignore[override]
        self, trace: list | None = None, token: str | None = None,  # type: ignore[type-arg]
    ) -> SsoResult:
        if self.error:
            raise self.error
        return SsoResult(session=requests.Session(), sso_id="alice01")


def make_client(settings: Settings, sso: SsoClient | None = None) -> TestClient:
    authenticator = Authenticator(settings.auth, sso=sso or FakeSso(), ems=fake_ems)
    return TestClient(create_app(settings, authenticator))


@pytest.fixture
def client(settings: Settings, migrated: str) -> Iterator[TestClient]:
    with make_client(settings, SimSso("alice01")) as c:
        yield c


# The agent beside ems-simulation: this service asks it, the browser sends no token.
SIMULATED_AGENT = "ws://127.0.0.1:28084/"
BROWSER_TOKEN = {"sso_token": "agent-token"}


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_config_is_public(client: TestClient) -> None:
    body = client.get("/api/v1/auth/config").json()
    assert body["mode"] == "sso"
    assert "SSO_AGENT_UNAVAILABLE" in body["sso_login_required_codes"]
    # The default settings point at ems-simulation on this PC.
    assert body["ems_simulated"] is True
    # The real agent: the browser asks it, with the request of the endpoint map.
    assert body["token_from_browser"] is True
    assert body["agent_request"].startswith("API?args=") and "GETTOKEN" in body["agent_request"]


def test_config_with_the_real_ems_is_not_simulated(settings: Settings, migrated: str) -> None:
    real = AuthSettings(
        ems_base_url="http://ems.example.corp", sso_host="http://im.example.corp:8088",
        sso_agent_url="ws://127.0.0.1:28083/",
    )
    with make_client(replace(settings, auth=real)) as c:
        assert c.get("/api/v1/auth/config").json()["ems_simulated"] is False


def test_login_session_and_logout(client: TestClient) -> None:
    res = sso_login(client, "alice01")
    assert res.status_code == 200, res.text
    login = res.json()
    assert login["user"]["employee_name"] == "Alice Nguyen"
    assert login["auth_method"] == "sso"

    session = client.get("/api/v1/auth/session", headers=bearer(login["token"]))
    assert session.status_code == 200
    assert session.json()["user"]["sso_id"] == "alice01"

    assert client.post("/api/v1/auth/logout", headers=bearer(login["token"])).status_code == 204
    assert client.get("/api/v1/auth/session", headers=bearer(login["token"])).status_code == 401


def test_login_without_anyone_logged_in_to_sso(client: TestClient) -> None:
    client.app.state.authenticator.sso.user = None  # type: ignore[attr-defined]
    res = client.post("/api/v1/auth/login", json=BROWSER_TOKEN)
    assert res.status_code == 401
    assert res.json()["code"] == "SSO_NOT_LOGGED_IN"


def test_login_of_an_sso_user_unknown_to_ems(client: TestClient) -> None:
    res = sso_login(client, "mallory")
    assert res.status_code == 401
    assert res.json()["code"] == "EMS_USER_NOT_FOUND"


def test_session_without_or_with_bad_token(client: TestClient) -> None:
    assert client.get("/api/v1/auth/session").status_code == 401
    assert client.get("/api/v1/auth/session", headers=bearer("nope")).status_code == 401


def test_expired_session_is_rejected(client: TestClient, migrated: str) -> None:
    token = sso_login(client, "alice01").json()["token"]

    async def expire() -> None:
        engine = create_engine(migrated)
        async with engine.begin() as conn:
            await conn.execute(
                update(UserSession).values(expires_at=utcnow() - timedelta(minutes=1))
            )
        await engine.dispose()

    asyncio.run(expire())
    assert client.get("/api/v1/auth/session", headers=bearer(token)).status_code == 401


def test_sso_login_ignores_typed_sso_id(settings: Settings, migrated: str) -> None:
    with make_client(settings) as c:
        res = c.post("/api/v1/auth/login", json={"sso_id": "someone-else", **BROWSER_TOKEN})
    assert res.status_code == 200
    assert res.json()["user"]["sso_id"] == "alice01"
    assert res.json()["auth_method"] == "sso"


def test_login_uses_the_token_of_the_users_agent(client: TestClient) -> None:
    # Each user's browser asks the agent on that user's machine, never the one of this server.
    assert sso_login(client, "alice01").status_code == 200
    assert client.app.state.authenticator.sso.tokens == ["agent-token-alice01"]  # type: ignore[attr-defined]


def test_login_without_the_browser_token_is_refused(client: TestClient) -> None:
    res = client.post("/api/v1/auth/login")
    assert res.status_code == 400
    assert res.json()["code"] == "SSO_TOKEN_REQUIRED"
    assert client.app.state.authenticator.sso.tokens == []  # type: ignore[attr-defined]


def test_simulated_agent_is_asked_by_the_service(settings: Settings, migrated: str) -> None:
    sim = replace(settings, auth=replace(settings.auth, sso_agent_url=SIMULATED_AGENT))
    sso = SimSso("alice01")
    with make_client(sim, sso) as c:
        assert c.get("/api/v1/auth/config").json()["token_from_browser"] is False
        assert c.post("/api/v1/auth/login", json=BROWSER_TOKEN).status_code == 200
    assert sso.tokens == [None]


def test_sso_agent_down(settings: Settings, migrated: str) -> None:
    error = LoginError("SSO_AGENT_UNAVAILABLE", "agent down", status_code=503, step="sso_agent")
    sim = replace(settings, auth=replace(settings.auth, sso_agent_url=SIMULATED_AGENT))
    with make_client(sim, FakeSso(error)) as c:
        res = c.post("/api/v1/auth/login")
    assert res.status_code == 503
    assert res.json()["code"] == "SSO_AGENT_UNAVAILABLE"


def test_diagnostic_needs_admin_outside_development(settings: Settings, migrated: str) -> None:
    # The test settings use env="test" (not development).
    with make_client(settings) as c:
        assert c.post("/api/v1/auth/sso/diagnose").status_code == 403
        res = c.post("/api/v1/auth/sso/diagnose", headers={"X-API-Key": ADMIN_KEY})
    assert res.status_code == 200
    assert res.json()["ok"] is True


def test_dev_login_is_gone(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PROCUREMENT_API_AUTH_MODE", "dev")
    with pytest.raises(ValueError, match="the .dev. login was removed"):
        load_settings()


def test_production_refuses_the_simulator(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PROCUREMENT_API_ENV", "production")
    monkeypatch.setenv("PROCUREMENT_API_KEY", "k")
    monkeypatch.setenv("EMS_BASE_URL", "http://ems.example.corp")
    monkeypatch.setenv("EDMS_SSO_HOST", "http://127.0.0.1:9000")
    monkeypatch.setenv("EDMS_WS_AGENT_URL", "ws://127.0.0.1:28083/")
    with pytest.raises(ValueError, match="EDMS_SSO_HOST point at ems-simulation"):
        load_settings()
    monkeypatch.setenv("EDMS_SSO_HOST", "http://im.example.corp:8088")
    assert load_settings().env == "production"


def test_auth_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PROCUREMENT_API_ENV", "development")
    monkeypatch.setenv("PROCUREMENT_API_AUTH_MODE", "SSO")
    monkeypatch.setenv("EMS_BASE_URL", "http://ems.local:9000/")
    monkeypatch.setenv("PROCUREMENT_API_SSO_SSOID_SOURCE", "cookie:X")
    auth = load_settings().auth
    assert auth.ems_base_url == "http://ems.local:9000"
    assert auth.ssoid_source == "cookie:X"

    # Empty (as in .env.example) means the default: EMS's start page.
    monkeypatch.setenv("PROCUREMENT_API_SSO_SSOID_SOURCE", "")
    assert load_settings().auth.ssoid_source.startswith("page:/ems/start|")
