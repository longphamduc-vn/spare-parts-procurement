"""Replenishment data: rules, substitute groups, the cart, custom names and lead times."""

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
    "bob01": EmsUser("bob01", "3", "VH000003", "Bob", "D1", "Maintenance", "20001"),
    "lec01": EmsUser("lec01", "4", "VH000004", "Lec", "D2", "LEC", "28754"),
    "buyer01": EmsUser("buyer01", "5", "VH000005", "Buyer", "D3", "Purchase", "28755"),
}
R = "/api/v1/replenishment"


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
        for name, role in (("lec01", "LEC"), ("buyer01", "VIEWER")):
            login(c, name)
            assert c.put(f"/api/v1/users/{name}/role", json={"role": role}, headers=boss).status_code == 200
        yield c


def login(c: TestClient, name: str) -> dict[str, str]:
    res = sso_login(c, name)
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


def rule(rid: str = "rule-1", **extra: object) -> dict[str, object]:
    return {"id": rid, "itemCode": "QDAA76348", "team": "TEAM-A", "orderQty": 2, "minStock": 1, **extra}


def test_rules_create_save_delete_with_versions(client: TestClient) -> None:
    alice = login(client, "alice01")
    res = client.put(f"{R}/rules/rule-1", json={"document": rule()}, headers=alice)
    assert res.status_code == 200, res.text
    assert res.json()["version"] == 1 and res.json()["document"]["id"] == "rule-1"

    # Created twice, or saved from an old copy: refused.
    res = client.put(f"{R}/rules/rule-1", json={"document": rule()}, headers=alice)
    assert res.status_code == 409 and res.json()["code"] == "REPLENISHMENT_EXISTS"
    assert client.put(f"{R}/rules/rule-1", json={"version": 1, "document": rule(orderQty=5)},
                      headers=alice).json()["version"] == 2
    res = client.put(f"{R}/rules/rule-1", json={"version": 1, "document": rule()}, headers=alice)
    assert res.status_code == 409 and res.json()["code"] == "REPLENISHMENT_CHANGED"
    assert res.json()["current_version"] == 2
    res = client.put(f"{R}/rules/rule-2", json={"version": 3, "document": rule("rule-2")}, headers=alice)
    assert res.json()["code"] == "REPLENISHMENT_NOT_FOUND"

    # Everyone reads; LEC does not change rules.
    lec = login(client, "lec01")
    [item] = client.get(f"{R}/rules", headers=lec).json()["items"]
    assert item["document"]["orderQty"] == 5 and item["updated_by"] == "VH000002"
    assert client.put(f"{R}/rules/rule-9", json={"document": rule("rule-9")}, headers=lec).status_code == 403

    res = client.put(f"{R}/rules/rule-3", json={"document": {"id": "rule-3", "team": "T"}}, headers=alice)
    assert res.status_code == 422 and res.json()["code"] == "REPLENISHMENT_INVALID"

    assert client.delete(f"{R}/rules/rule-1", params={"version": 1}, headers=alice).status_code == 409
    assert client.delete(f"{R}/rules/rule-1", params={"version": 2}, headers=alice).status_code == 204
    assert client.get(f"{R}/rules", headers=alice).json()["items"] == []


def test_substitute_groups_keep_a_code_in_one_group(client: TestClient) -> None:
    lec = login(client, "lec01")
    g1 = {"name": "Sensors", "direction": "TWO_WAY", "primaryCode": "QA1", "codes": ["QA1", "QA2"]}
    assert client.put(f"{R}/substitute-groups/g1", json={"document": g1}, headers=lec).status_code == 200
    res = client.put(f"{R}/substitute-groups/g2",
                     json={"document": {**g1, "name": "Other", "primaryCode": "QA2", "codes": ["QA2", "QA3"]}},
                     headers=lec)
    assert res.status_code == 409 and res.json()["code"] == "SUBSTITUTE_CODE_TAKEN"
    res = client.put(f"{R}/substitute-groups/g2", json={"document": {**g1, "primaryCode": "QZ"}}, headers=lec)
    assert res.status_code == 422
    # The group itself may keep its codes when saved again.
    res = client.put(f"{R}/substitute-groups/g1", json={"version": 1, "document": {**g1, "note": "x"}}, headers=lec)
    assert res.status_code == 200
    assert client.put(f"{R}/substitute-groups/g3", json={"document": g1},
                      headers=login(client, "buyer01")).status_code == 403


def test_the_cart_is_each_users_own(client: TestClient) -> None:
    alice, bob = login(client, "alice01"), login(client, "bob01")
    line = {"itemCode": "QDAA76348", "team": "TEAM-A", "quantity": 1, "source": "MANUAL"}
    assert client.put(f"{R}/prep-lines/l1", json={"document": line}, headers=alice).status_code == 200
    assert [i["document"]["id"] for i in client.get(f"{R}/prep-lines", headers=alice).json()["items"]] == ["l1"]
    assert client.get(f"{R}/prep-lines", headers=bob).json()["items"] == []
    res = client.put(f"{R}/prep-lines/l1", json={"version": 1, "document": line}, headers=bob)
    assert res.status_code == 403
    assert client.delete(f"{R}/prep-lines/l1", params={"version": 1}, headers=bob).status_code == 403
    assert client.put(f"{R}/prep-lines/l2", json={"document": line}, headers=login(client, "lec01")).status_code == 403
    assert client.delete(f"{R}/prep-lines/l1", params={"version": 1}, headers=alice).status_code == 204


def test_custom_names_and_lead_times(client: TestClient) -> None:
    alice = login(client, "alice01")
    res = client.put("/api/v1/item-notes/qdaa76348", json={"custom_name": " Door sensor "}, headers=alice)
    assert res.json() == {"code": "QDAA76348", "custom_name": "Door sensor", "lead_time_days": 0, "kept": True}
    client.put("/api/v1/item-notes/QDAA76348", json={"lead_time_days": 30}, headers=login(client, "lec01"))
    assert client.get("/api/v1/item-notes", headers=alice).json() == {
        "custom_names": {"QDAA76348": "Door sensor"}, "lead_times": {"QDAA76348": 30}}
    # Clearing both removes the note.
    client.put("/api/v1/item-notes/QDAA76348", json={"custom_name": ""}, headers=alice)
    res = client.put("/api/v1/item-notes/QDAA76348", json={"lead_time_days": 0}, headers=alice)
    assert res.json()["kept"] is False
    assert client.get("/api/v1/item-notes", headers=alice).json() == {"custom_names": {}, "lead_times": {}}
    assert client.put("/api/v1/item-notes/Q1", json={"custom_name": "x"},
                      headers=login(client, "buyer01")).status_code == 403
