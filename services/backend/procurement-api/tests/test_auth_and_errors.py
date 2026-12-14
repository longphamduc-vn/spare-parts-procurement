import pytest
from fastapi.testclient import TestClient

from procurement_api.settings import DEV_DEFAULT_API_KEY, load_settings
from tests.conftest import ADMIN_KEY, API_KEY


def test_missing_key_is_401_problem(client: TestClient) -> None:
    res = client.get("/api/v1/me")
    assert res.status_code == 401
    assert res.headers["content-type"].startswith("application/problem+json")
    body = res.json()
    assert body["code"] == "UNAUTHORIZED"
    assert body["instance"] == "/api/v1/me"


def test_wrong_key_is_401(client: TestClient) -> None:
    assert client.get("/api/v1/me", headers={"X-API-Key": "nope"}).status_code == 401


def test_web_key(client: TestClient) -> None:
    res = client.get("/api/v1/me", headers={"X-API-Key": API_KEY})
    assert res.status_code == 200
    assert res.json() == {"consumer_id": "procurement-web", "is_admin": False}


def test_admin_key(client: TestClient) -> None:
    res = client.get("/api/v1/me", headers={"X-API-Key": ADMIN_KEY})
    assert res.json()["is_admin"] is True


def test_unknown_route_is_404_problem(client: TestClient) -> None:
    res = client.get("/api/v1/does-not-exist")
    assert res.status_code == 404
    assert res.json()["code"] == "NOT_FOUND"


def test_dev_keys_only_in_development(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("PROCUREMENT_API_KEY", raising=False)
    monkeypatch.delenv("PROCUREMENT_API_ADMIN_KEY", raising=False)

    monkeypatch.setenv("PROCUREMENT_API_ENV", "development")
    assert DEV_DEFAULT_API_KEY in load_settings().api_keys

    monkeypatch.setenv("PROCUREMENT_API_ENV", "production")
    real_hosts(monkeypatch)
    assert load_settings().api_keys == {}


def real_hosts(monkeypatch: pytest.MonkeyPatch) -> None:
    """Production refuses EMS / SSO settings that point at ems-simulation (the defaults do)."""
    monkeypatch.setenv("EMS_BASE_URL", "http://ems.example.corp")
    monkeypatch.setenv("EDMS_SSO_HOST", "http://im.example.corp:8088")
    monkeypatch.setenv("EDMS_WS_AGENT_URL", "ws://127.0.0.1:28083/")


def test_configured_keys(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PROCUREMENT_API_ENV", "production")
    real_hosts(monkeypatch)
    monkeypatch.setenv("PROCUREMENT_API_KEY", "k1")
    monkeypatch.setenv("PROCUREMENT_API_ADMIN_KEY", "k2")
    keys = load_settings().api_keys
    assert keys["k1"].consumer_id == "procurement-web"
    assert keys["k2"].is_admin
