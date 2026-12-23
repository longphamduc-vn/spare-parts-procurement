"""Requisitions: register, save with a version, review steps stamped by the API, rights."""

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
    "audit01": EmsUser("audit01", "5", "VH000005", "Audit", "D3", "Audit", "28755"),
}
R = "/api/v1/requisitions"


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
        for name, role in (("lec01", "LEC"), ("audit01", "VIEWER")):
            login(c, name)
            assert c.put(f"/api/v1/users/{name}/role", json={"role": role}, headers=boss).status_code == 200
        yield c


def login(c: TestClient, name: str) -> dict[str, str]:
    res = sso_login(c, name)
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


def draft(rid: str = "REQ-1", **extra: object) -> dict[str, object]:
    return {"id": rid, "code": "QDAA76348", "itemCode": "QDAA76348", "title": "Sensor", "quantity": 2,
            "unit": "EA", "status": "SUBMITTED", "team": "TEAM-A", "reviewStage": "LEC",
            "createdAt": "2026-12-10T08:00:00Z", **extra}


def register(c: TestClient, headers: dict[str, str], *docs: dict[str, object]) -> list[dict[str, object]]:
    res = c.post(R, json={"requisitions": list(docs)}, headers=headers)
    assert res.status_code == 201, res.text
    return res.json()["items"]


def test_register_read_and_list(client: TestClient) -> None:
    alice = login(client, "alice01")
    [made] = register(client, alice, draft())
    req = made["requisition"]
    assert made["version"] == 1 and made["updated_by"] == "VH000002"
    # The requestor is the logged-in user; the history starts empty.
    assert req["requestorEmployeeId"] == "VH000002" and req["requestedBy"] == "VH000002 (Alice)"
    assert req["reviewHistory"] == []

    assert client.get(f"{R}/REQ-1", headers=alice).json()["requisition"]["title"] == "Sensor"
    register(client, alice, draft("REQ-2", status="DRAFT", team="TEAM-B"))
    lst = client.get(R, params={"status": ["SUBMITTED", "APPROVED"]}, headers=alice).json()
    assert [i["requisition"]["id"] for i in lst["items"]] == ["REQ-1"] and lst["total"] == 1
    assert client.get(R, params={"team": "TEAM-B"}, headers=alice).json()["total"] == 1
    assert client.get(R, params={"requestor": "VH000002"}, headers=alice).json()["total"] == 2

    # Ids are unique; a missing one is made by the API.
    res = client.post(R, json={"requisitions": [draft()]}, headers=alice)
    assert res.status_code == 409 and res.json()["code"] == "REQUISITION_EXISTS"
    [auto] = register(client, alice, {k: v for k, v in draft().items() if k != "id"})
    assert auto["requisition"]["id"].startswith("REQ-")
    assert client.get(f"{R}/NOPE", headers=alice).json()["code"] == "REQUISITION_NOT_FOUND"


def test_register_checks(client: TestClient) -> None:
    alice = login(client, "alice01")
    res = client.post(R, json={"requisitions": [draft(status="WHATEVER")]}, headers=alice)
    assert res.status_code == 422 and res.json()["code"] == "REQUISITION_INVALID"
    # An Engineer registers only for themself; LEC does not register; a super admin may name the requestor.
    other = draft(requestorEmployeeId="VH000003", requestorName="Bob")
    res = client.post(R, json={"requisitions": [other]}, headers=alice)
    assert res.status_code == 403 and res.json()["code"] == "REQUISITION_FORBIDDEN"
    res = client.post(R, json={"requisitions": [other]}, headers=login(client, "lec01"))
    assert res.status_code == 403 and res.json()["code"] == "REQUISITION_FORBIDDEN"
    [made] = register(client, login(client, "boss01"), other)
    assert made["requisition"]["requestorEmployeeId"] == "VH000003"
    # Bob is the requestor, so Bob may change it.
    bob = login(client, "bob01")
    res = client.put(f"{R}/REQ-1", json={"version": 1, "requisition": {**other, "quantity": 3}}, headers=bob)
    assert res.status_code == 200, res.text
    # AUDITOR only reads.
    res = client.post(R, json={"requisitions": [draft("REQ-9")]}, headers=login(client, "audit01"))
    assert res.status_code == 403


def test_save_needs_the_version_read_and_the_owner(client: TestClient) -> None:
    alice = login(client, "alice01")
    register(client, alice, draft())
    res = client.put(f"{R}/REQ-1", json={"version": 1, "requisition": draft(quantity=5)}, headers=alice)
    assert res.status_code == 200 and res.json()["version"] == 2
    assert res.json()["requisition"]["quantity"] == 5

    # Saved from an old copy: refused.
    res = client.put(f"{R}/REQ-1", json={"version": 1, "requisition": draft(quantity=7)}, headers=alice)
    assert res.status_code == 409 and res.json()["code"] == "REQUISITION_CHANGED"
    assert res.json()["current_version"] == 2

    # Someone else's requisition, and the requestor fields cannot be taken over.
    bob = login(client, "bob01")
    res = client.put(f"{R}/REQ-1", json={"version": 2, "requisition": draft()}, headers=bob)
    assert res.status_code == 403
    res = client.put(f"{R}/REQ-1", json={"version": 2, "requisition": draft(requestorEmployeeId="VH000003")},
                     headers=alice)
    assert res.json()["requisition"]["requestorEmployeeId"] == "VH000002"
    res = client.put(f"{R}/REQ-1", json={"version": 3, "requisition": draft(id="REQ-X")}, headers=alice)
    assert res.status_code == 422


def test_an_lec_save_without_the_requestor_keeps_it(client: TestClient) -> None:
    alice, lec = login(client, "alice01"), login(client, "lec01")
    register(client, alice, draft())
    res = client.put(f"{R}/REQ-1", json={"version": 1, "requisition": draft(status="APPROVED")}, headers=lec)
    assert res.json()["requisition"]["requestorEmployeeId"] == "VH000002"
    # So the requestor still owns it.
    res = client.put(f"{R}/REQ-1", json={"version": 2, "requisition": draft(status="APPROVED", quantity=4)},
                     headers=alice)
    assert res.status_code == 200, res.text


def test_review_steps_are_stamped_by_the_api(client: TestClient) -> None:
    alice, lec = login(client, "alice01"), login(client, "lec01")
    register(client, alice, draft())
    step = {"action": "REQUEST_INFO", "role": "REVIEWER", "stage": "LEC", "note": "Which line?",
            "fields": ["lines"], "by": "Someone Else", "at": "2000-01-01T00:00:00Z"}
    res = client.post(f"{R}/REQ-1/review",
                      json={"version": 1, "event": step,
                            "requisition": draft(status="FEEDBACK_PENDING")}, headers=lec)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["requisition"]["status"] == "FEEDBACK_PENDING" and body["version"] == 2
    [ev] = body["requisition"]["reviewHistory"]
    assert ev["by"] == "Lec" and ev["byEmployeeId"] == "VH000004" and not ev["at"].startswith("2000")
    assert ev["fields"] == ["lines"] and ev["note"] == "Which line?" and ev["id"].startswith("RE-")

    # The requestor answers; a REQUESTOR cannot act as REVIEWER.
    res = client.post(f"{R}/REQ-1/review", json={"version": 2, "event": {"action": "APPROVE", "role": "REVIEWER"}},
                      headers=alice)
    assert res.status_code == 403
    res = client.post(f"{R}/REQ-1/review",
                      json={"version": 2, "event": {"id": "ev-2", "action": "RESUBMIT", "role": "REQUESTOR"}},
                      headers=alice)
    history = res.json()["requisition"]["reviewHistory"]
    assert [e["action"] for e in history] == ["REQUEST_INFO", "RESUBMIT"] and history[1]["id"] == "ev-2"
    # The history is part of every read.
    listed = client.get(R, headers=alice).json()["items"][0]["requisition"]
    assert len(listed["reviewHistory"]) == 2

    # A save can carry steps too; an empty save is refused.
    res = client.put(f"{R}/REQ-1", json={"version": 3, "requisition": draft(status="APPROVED"),
                                         "events": [{"action": "APPROVE", "role": "REVIEWER", "quantity": 2}]},
                     headers=lec)
    assert res.json()["requisition"]["reviewHistory"][-1]["quantity"] == 2
    res = client.post(f"{R}/REQ-1/review", json={"version": 4, "event": {"action": "X", "role": "ADMIN"}}, headers=lec)
    assert res.status_code == 403


def test_the_api_numbers_requisitions(client: TestClient) -> None:
    from procurement_api.db import utcnow

    year = utcnow().year
    alice = login(client, "alice01")
    a, b = register(client, alice, draft("REQ-1", code=f"REQ-{year}-001"), draft("REQ-2", code=f"REQ-{year}-001"))
    assert [a["requisition"]["code"], b["requisition"]["code"]] == [f"REQ-{year}-001", f"REQ-{year}-002"]
    # The item code sent as ``code`` stays as ``itemCode``.
    (c,) = register(client, alice, {**draft("REQ-3", code="QDAA74444"), "itemCode": None})
    assert c["requisition"]["code"] == f"REQ-{year}-003" and c["requisition"]["itemCode"] == "QDAA74444"
    # A save keeps the number.
    res = client.put(f"{R}/REQ-1", json={"version": 1, "requisition": draft(code=f"REQ-{year}-777")}, headers=alice)
    assert res.status_code == 200 and res.json()["requisition"]["code"] == f"REQ-{year}-001"


def test_reading_needs_a_login(client: TestClient) -> None:
    assert client.get(R).status_code == 401
