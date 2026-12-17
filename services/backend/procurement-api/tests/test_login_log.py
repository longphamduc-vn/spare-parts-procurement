"""Login log: sign-ins, failed sign-ins and sign-outs, kept PROCUREMENT_API_LOGIN_LOG_DAYS."""

import asyncio
from collections.abc import Iterator
from dataclasses import replace
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from starlette.requests import Request

from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.auth.login_log import client_ip
from procurement_api.auth.windows import WindowsAuthenticator
from procurement_api.db import create_engine, utcnow
from procurement_api.models import LoginEvent
from procurement_api.settings import Settings
from tests.fakes import SimSso, sso_login
from tests.test_auth_api import fake_ems
from tests.test_auth_windows import ACCOUNTS, FakeContext, FakeDirectory, negotiate

HISTORY = "/api/v1/users/login-history"


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def admin_settings(settings: Settings) -> Settings:
    return replace(settings, super_admins=("alice01",))


@pytest.fixture
def client(admin_settings: Settings, migrated: str) -> Iterator[TestClient]:
    authenticator = Authenticator(admin_settings.auth, sso=SimSso("alice01"), ems=fake_ems)
    with TestClient(create_app(admin_settings, authenticator)) as c:
        yield c


def events(client: TestClient, token: str, query: str = "") -> list[dict[str, str]]:
    res = client.get(f"{HISTORY}{query}", headers=bearer(token))
    assert res.status_code == 200, res.text
    return res.json()["events"]  # type: ignore[no-any-return]


def test_sso_sign_in_failure_and_sign_out_are_logged(client: TestClient) -> None:
    client.app.state.authenticator.sso.user = None  # type: ignore[attr-defined]
    assert client.post("/api/v1/auth/login", json={"sso_token": "t"}).status_code == 401
    token = sso_login(client, "alice01").json()["token"]
    other = sso_login(client, "alice01").json()["token"]
    assert client.post("/api/v1/auth/logout", headers=bearer(other)).status_code == 204

    rows = events(client, token)
    assert [(r["event"], r["method"], r["sso_id"], r["code"]) for r in rows] == [
        ("logout", "sso", "alice01", ""),
        ("login", "sso", "alice01", ""),
        ("login", "sso", "alice01", ""),
        ("failed", "sso", "", "SSO_NOT_LOGGED_IN"),
    ]
    assert rows[1]["employee_name"] == "Alice Nguyen"
    assert rows[1]["user_agent"] == "testclient"
    assert [r["event"] for r in events(client, token, "?event=failed")] == ["failed"]


def test_windows_sign_in_and_refusal_are_logged(admin_settings: Settings, migrated: str) -> None:
    windows = replace(admin_settings,
                      auth=replace(admin_settings.auth, mode="windows", windows_domains=("corp",)))
    app = create_app(windows)
    app.state.windows_auth = WindowsAuthenticator(("corp",), context_factory=lambda: FakeContext(ACCOUNTS))
    app.state.directory = FakeDirectory(searches=[])
    with TestClient(app) as c:
        assert c.get("/api/v1/auth/windows", headers=negotiate(b"krb-ghost")).status_code == 403
        assert c.get("/api/v1/auth/windows", headers=negotiate(b"ntlm-1")).status_code == 401
        token = c.get("/api/v1/auth/windows", headers=negotiate(b"ntlm-3")).json()["token"]
        rows = events(c, token)
    # The NTLM challenge round is not an event.
    assert [(r["event"], r["method"], r["sso_id"], r["code"]) for r in rows] == [
        ("login", "windows", "alice01", ""),
        ("failed", "windows", "ghost9", "WINDOWS_USER_NOT_IN_EMS"),
    ]


def test_events_past_the_kept_days_are_dropped(
    admin_settings: Settings, migrated: str
) -> None:
    async def old_event() -> None:
        engine = create_engine(migrated)
        async with engine.begin() as conn:
            await conn.execute(LoginEvent.__table__.insert().values(  # type: ignore[attr-defined]
                at=utcnow() - timedelta(days=3), event="login", method="sso", sso_id="old01"))
        await engine.dispose()

    asyncio.run(old_event())
    short = replace(admin_settings, login_log_days=2)
    authenticator = Authenticator(short.auth, sso=SimSso("alice01"), ems=fake_ems)
    with TestClient(create_app(short, authenticator)) as c:
        token = sso_login(c, "alice01").json()["token"]
        assert [r["sso_id"] for r in events(c, token)] == ["alice01"]


def test_only_admins_read_the_log(settings: Settings, migrated: str) -> None:
    authenticator = Authenticator(settings.auth, sso=SimSso("bob02"), ems=fake_ems)
    with TestClient(create_app(settings, authenticator)) as c:
        res = sso_login(c, "alice01")  # a REQUESTOR here: no super admin in these settings
        assert c.get(HISTORY, headers=bearer(res.json()["token"])).status_code == 403


def _request(host: str, forwarded: str = "") -> Request:
    headers = [(b"x-forwarded-for", forwarded.encode())] if forwarded else []
    return Request({"type": "http", "client": (host, 50000), "headers": headers})


@pytest.mark.parametrize(
    ("host", "forwarded", "ip"),
    [
        ("127.0.0.1", "10.0.0.7, 127.0.0.1", "10.0.0.7"),  # behind the web's /papi proxy
        ("10.0.0.9", "", "10.0.0.9"),  # straight to the API (Windows login)
        ("10.0.0.9", "1.2.3.4", "10.0.0.9"),  # a forwarded address from elsewhere is not believed
    ],
)
def test_client_ip(host: str, forwarded: str, ip: str) -> None:
    assert client_ip(_request(host, forwarded)) == ip
