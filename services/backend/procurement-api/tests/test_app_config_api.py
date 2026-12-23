"""Shared settings: read by everyone, saved by LEC or ADMIN with the version read."""

from collections.abc import Iterator
from dataclasses import replace

import pytest
import requests
from ems_auth import EmsUser, LoginError
from fastapi.testclient import TestClient

from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.settings import AuthSettings, Settings
from tests.fakes import SimSso, sso_login

USERS = {
    "boss01": EmsUser("boss01", "1", "VH000001", "Boss", "D1", "Maintenance", "20001"),
    "alice01": EmsUser("alice01", "2", "VH000002", "Alice", "D1", "Maintenance", "20001"),
    "lec01": EmsUser("lec01", "4", "VH000004", "Lec", "D2", "LEC", "28754"),
}
C = "/api/v1/config"


@pytest.fixture
def client(settings: Settings, migrated: str) -> Iterator[TestClient]:
    def fake_ems(_s: requests.Session, _a: AuthSettings, sso_id: str) -> EmsUser:
        if sso_id.lower() not in USERS:
            raise LoginError("EMS_USER_NOT_FOUND", "no such user", status_code=401)
        return USERS[sso_id.lower()]

    app = create_app(replace(settings, super_admins=("boss01",)),
                     Authenticator(settings.auth, sso=SimSso(), ems=fake_ems))
    with TestClient(app) as c:
        boss = login(c, "boss01")
        login(c, "lec01")  # a role is kept on the person: they sign in first
        assert c.put("/api/v1/users/lec01/role", json={"role": "LEC"}, headers=boss).status_code == 200
        yield c


def login(c: TestClient, name: str) -> dict[str, str]:
    res = sso_login(c, name)
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


def test_settings_are_saved_with_their_version(client: TestClient) -> None:
    lec, alice = login(client, "lec01"), login(client, "alice01")
    assert client.get(C, headers=alice).json() == {"items": {}}

    reasons = [{"code": "BM", "label": "Breakdown", "slaHours": 4, "priority": "URGENT"}]
    res = client.put(f"{C}/demand-reasons", json={"version": None, "value": reasons}, headers=lec)
    assert res.status_code == 200 and res.json()["version"] == 1
    items = client.get(C, headers=alice).json()["items"]
    assert items["demand-reasons"]["value"] == reasons and items["demand-reasons"]["updated_by"] == "VH000004"

    # A save from an old copy, or a second "first" save: refused.
    assert client.put(f"{C}/demand-reasons", json={"version": 1, "value": []}, headers=lec).json()["version"] == 2
    res = client.put(f"{C}/demand-reasons", json={"version": 1, "value": reasons}, headers=lec)
    assert res.status_code == 409 and res.json()["code"] == "CONFIG_CHANGED" and res.json()["current_version"] == 2
    res = client.put(f"{C}/sg-targets", json={"version": 3, "value": {}}, headers=lec)
    assert res.status_code == 409 and res.json()["current_version"] is None
    # docs/plans/permissions-plan.md: alert thresholds and the LEC list are ADMIN's.
    for key in ("sla-policy", "overdue-alerts", "lec-reviewers"):
        res = client.put(f"{C}/{key}", json={"version": None, "value": {}}, headers=lec)
        assert res.status_code == 403 and res.json()["code"] == "CONFIG_FORBIDDEN"


def test_who_saves_and_which_keys(client: TestClient) -> None:
    alice = login(client, "alice01")
    res = client.put(f"{C}/sg-targets", json={"value": {}}, headers=alice)
    assert res.status_code == 403 and res.json()["code"] == "CONFIG_FORBIDDEN"
    boss = login(client, "boss01")
    assert client.put(f"{C}/mail-templates", json={"value": {"a": 1}}, headers=boss).status_code == 200
    res = client.put(f"{C}/nope", json={"value": 1}, headers=boss)
    assert res.status_code == 404 and res.json()["code"] == "CONFIG_UNKNOWN"
    assert client.put(f"{C}/lec-reviewers", json={"value": None}, headers=boss).status_code == 422
    assert client.get(C).status_code == 401
