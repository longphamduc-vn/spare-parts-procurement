"""Roles: super admins (PROCUREMENT_API_SUPER_ADMINS), ADMIN grants, the default role."""

import asyncio
from collections.abc import Iterator
from dataclasses import replace
from typing import Any

import pytest
import requests
from ems_auth.ems import EmsUser
from ems_auth.errors import LoginError
from fastapi.testclient import TestClient
from sqlalchemy import insert

from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.db import create_engine
from procurement_api.models import Item
from procurement_api.settings import AuthSettings, Settings, load_settings
from tests.fakes import SimSso, sso_login

PEOPLE = {
    name: EmsUser(sso_id=name, user_id=str(i), employee_number=f"VH{i:06d}",
                  employee_name=name.title(), department_code="D1",
                  department_name="Maintenance", organization_id="20001")
    for i, name in enumerate(["boss01", "alice01", "bob02", "lec03", "carl04", "dave05"], start=1)
}


def fake_ems(_s: requests.Session, _settings: AuthSettings, sso_id: str) -> EmsUser:
    if sso_id.lower() not in PEOPLE:
        raise LoginError("EMS_USER_NOT_FOUND", "no such user", status_code=401, step="ems_login")
    return PEOPLE[sso_id.lower()]


@pytest.fixture
def client(settings: Settings, migrated: str) -> Iterator[TestClient]:
    auth = settings.auth
    app_settings = replace(settings, auth=auth, super_admins=("boss01",))
    with TestClient(create_app(app_settings, Authenticator(auth, sso=SimSso(), ems=fake_ems))) as c:
        yield c


def login(c: TestClient, name: str) -> tuple[dict[str, str], dict[str, object]]:
    res = sso_login(c, name)
    assert res.status_code == 200, res.text
    body = res.json()
    return {"Authorization": f"Bearer {body['token']}"}, body


def test_super_admin_and_default_role(client: TestClient) -> None:
    _, boss = login(client, "BOSS01")  # case does not matter
    assert boss["role"] == "ADMIN"
    assert boss["is_super_admin"] is True
    _, alice = login(client, "alice01")
    assert alice["role"] == "REQUESTOR"
    assert alice["is_super_admin"] is False


def test_login_without_an_employee_number_is_refused(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(PEOPLE, "noemp01", replace(PEOPLE["alice01"], sso_id="noemp01", employee_number=""))
    res = sso_login(client, "noemp01")
    assert res.status_code == 403 and res.json()["code"] == "EMS_NO_EMPLOYEE_NUMBER"


def test_the_role_follows_the_employee_number_not_the_login_name(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    boss, _ = login(client, "boss01")
    login(client, "alice01")
    assert client.put("/api/v1/users/alice01/role", json={"role": "LEC"}, headers=boss).status_code == 200
    # The same person through another login method (Windows: the name before the @ of the e-mail).
    monkeypatch.setitem(PEOPLE, "alice.w", replace(PEOPLE["alice01"], sso_id="alice.w"))
    _, again = login(client, "alice.w")
    assert again["role"] == "LEC"


def test_super_admin_grants_and_the_role_applies_at_once(client: TestClient) -> None:
    boss, _ = login(client, "boss01")
    alice, _ = login(client, "alice01")

    res = client.put("/api/v1/users/alice01/role", json={"role": "lec"}, headers=boss)
    assert res.status_code == 200, res.text
    assert res.json()["role"] == "LEC"
    assert res.json()["role_granted_by"] == "VH000001"  # the granter's employee number (design v7)
    # The session reads the role on each call: no new login needed.
    assert client.get("/api/v1/auth/session", headers=alice).json()["role"] == "LEC"

    listed = client.get("/api/v1/users", headers=boss).json()
    assert listed["default_role"] == "REQUESTOR"
    assert "VIEWER" in listed["roles"] and "BUYER" not in listed["roles"]
    by_name = {u["sso_id"]: u for u in listed["users"]}
    assert by_name["boss01"]["is_super_admin"] is True
    assert by_name["alice01"]["employee_name"] == "Alice01"
    assert by_name["alice01"]["granted"] is True

    assert client.delete("/api/v1/users/alice01/role", headers=boss).json()["role"] == "REQUESTOR"


def test_role_for_someone_who_never_logged_in(client: TestClient) -> None:
    boss, _ = login(client, "boss01")
    # The role lives on the person (design v7): a login not in People gets none until they are.
    res = client.put("/api/v1/users/bob02/role", json={"role": "VIEWER"}, headers=boss)
    assert res.status_code == 404 and res.json()["code"] == "USER_NOT_FOUND"
    login(client, "bob02")
    assert client.put("/api/v1/users/bob02/role", json={"role": "VIEWER"}, headers=boss).status_code == 200
    _, bob = login(client, "bob02")
    assert bob["role"] == "VIEWER"


def test_only_a_super_admin_handles_admin(client: TestClient) -> None:
    boss, _ = login(client, "boss01")
    alice, _ = login(client, "alice01")
    login(client, "bob02")

    # A plain user may not list or grant.
    assert client.get("/api/v1/users", headers=alice).status_code == 403
    assert client.put("/api/v1/users/bob02/role", json={"role": "VIEWER"}, headers=alice).status_code == 403

    # Alice becomes ADMIN: she grants ordinary roles, not ADMIN.
    assert client.put("/api/v1/users/alice01/role", json={"role": "ADMIN"}, headers=boss).status_code == 200
    assert client.put("/api/v1/users/bob02/role", json={"role": "VIEWER"}, headers=alice).status_code == 200
    res = client.put("/api/v1/users/bob02/role", json={"role": "ADMIN"}, headers=alice)
    assert res.status_code == 403
    assert res.json()["code"] == "SUPER_ADMIN_REQUIRED"
    # ...and cannot demote herself or the super admin.
    assert client.delete("/api/v1/users/alice01/role", headers=alice).json()["code"] == "SUPER_ADMIN_REQUIRED"
    res = client.put("/api/v1/users/boss01/role", json={"role": "VIEWER"}, headers=boss)
    assert res.status_code == 409
    assert res.json()["code"] == "ROLE_LOCKED"


@pytest.mark.parametrize(
    ("path", "role", "code"),
    [("alice01", "KING", "ROLE_INVALID"), ("alice01", "BUYER", "ROLE_INVALID"), ("bad name!", "VIEWER", "SSOID_INVALID")],
)
def test_invalid_input(client: TestClient, path: str, role: str, code: str) -> None:
    boss, _ = login(client, "boss01")
    res = client.put(f"/api/v1/users/{path}/role", json={"role": role}, headers=boss)
    assert res.status_code == 422
    assert res.json()["code"] == code


def test_role_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PROCUREMENT_API_SUPER_ADMINS", " PhamX01 , other ")
    monkeypatch.setenv("PROCUREMENT_API_DEFAULT_ROLE", "lec")
    s = load_settings()
    assert s.super_admins == ("phamx01", "other")
    assert s.default_role == "LEC"
    monkeypatch.setenv("PROCUREMENT_API_DEFAULT_ROLE", "ADMIN")
    with pytest.raises(ValueError, match="DEFAULT_ROLE"):
        load_settings()


def test_viewer_is_the_default_and_buyer_is_gone(monkeypatch: pytest.MonkeyPatch) -> None:
    from procurement_api.auth.roles import role_info
    from procurement_api.models import Person

    monkeypatch.delenv("PROCUREMENT_API_DEFAULT_ROLE", raising=False)
    s = load_settings()
    assert s.default_role == "VIEWER"
    # A role granted before BUYER was removed counts as not granted.
    info = role_info(s, "old01", Person(employee_no="E1", sso_id="old01", role="BUYER"))
    assert (info.role, info.granted) == ("VIEWER", False)
    monkeypatch.setenv("PROCUREMENT_API_DEFAULT_ROLE", "BUYER")
    with pytest.raises(ValueError, match="DEFAULT_ROLE"):
        load_settings()


def test_the_session_lists_the_permissions(client: TestClient) -> None:
    boss, _ = login(client, "boss01")
    alice, body = login(client, "alice01")
    # The test settings make the default role REQUESTOR (Engineer).
    assert body["permissions"]["requisition.create"] == "PROCESS"
    assert "requisition.review" not in body["permissions"]
    client.put("/api/v1/users/alice01/role", json={"role": "LEC"}, headers=boss)
    perms = client.get("/api/v1/auth/session", headers=alice).json()["permissions"]
    assert perms["requisition.review"] == "DEPT" and "requisition.create" not in perms
    assert client.get("/api/v1/auth/session", headers=boss).json()["permissions"]["users.role.grant"] == "ALL"



def test_positions(client: TestClient) -> None:
    boss, _ = login(client, "boss01")
    make_org(client, boss)
    lec, _ = login(client, "lec03")
    alice, _ = login(client, "alice01")
    login(client, "carl04")
    client.put("/api/v1/users/lec03/role", json={"role": "LEC"}, headers=boss)

    def place(h: dict[str, str], who: str, **body: str) -> Any:
        return client.put(f"/api/v1/users/{who}/position", json=body, headers=h)

    # ADMIN places the LEC in Tech Team 1.
    res = place(boss, "lec03", team="A")
    assert res.status_code == 200 and res.json()["dept_code"] == "T1"
    # The LEC places people of their department, not into another one.
    assert place(lec, "alice01", team="A", part="P1", process="PA").status_code == 200
    res = place(lec, "carl04", team="B")
    assert res.status_code == 403 and res.json()["code"] == "POSITION_FORBIDDEN"
    assert place(lec, "alice01", part="P9").status_code == 422
    # The engineer changes their own process, to one of their processes, nothing else, nobody else.
    res = place(alice, "alice01", process="PB")
    assert res.status_code == 422 and res.json()["code"] == "POSITION_INVALID"
    res = client.put("/api/v1/personnel/VH000002", json={"processes": ["PA", "PB"]}, headers=boss)
    assert res.status_code == 200 and (res.json()["processes"], res.json()["process"]) == (["PA", "PB"], "PA")
    assert place(alice, "alice01", process="PB").status_code == 200
    assert place(alice, "alice01", team="B").status_code == 403
    assert place(alice, "carl04", process="PB").status_code == 403
    session = client.get("/api/v1/auth/session", headers=alice).json()
    assert session["position"] == {"dept_code": "T1", "team": "A", "team_id": "A", "part": "P1", "process": "PB"}
    # The LEC lists their department and the people not placed yet.
    listed = {u["sso_id"]: u for u in client.get("/api/v1/users", headers=lec).json()["users"]}
    assert set(listed) == {"alice01", "lec03", "carl04"} and listed["alice01"]["part"] == "P1"
    assert client.get("/api/v1/users", headers=alice).status_code == 403


def make_org(client: TestClient, boss: dict[str, str]) -> None:
    """Departments T1 (team A, part P1 with unit U1) and T2 (team B), processes PA and PB."""
    res = client.post("/api/v1/master/processes/bulk",
                      json={"upserts": [{"code": "PA", "name": "Process A"}, {"code": "PB", "name": "PB"}]}, headers=boss)
    assert res.status_code == 200, res.text
    nodes = [{"code": "PL", "level": "PLANT"},
             {"code": "T1", "level": "DEPARTMENT", "parent_code": "PL"},
             {"code": "T2", "level": "DEPARTMENT", "parent_code": "PL"},
             {"code": "A", "level": "TEAM", "parent_code": "T1", "processes": ["PA", "PB"]},
             {"code": "B", "level": "TEAM", "parent_code": "T2"},
             {"code": "P1", "level": "PART", "parent_code": "A", "processes": ["PA", "PB"]},
             {"code": "U1", "level": "UNIT", "parent_code": "P1", "processes": ["PA", "PB"]}]
    res = client.post("/api/v1/org/bulk", json={"upserts": nodes}, headers=boss)
    assert res.status_code == 200, res.text


def test_engineer_processes_stay_inside_their_part(client: TestClient) -> None:
    boss, _ = login(client, "boss01")
    make_org(client, boss)
    login(client, "alice01")
    save_process = client.post("/api/v1/master/processes/bulk",
                               json={"upserts": [{"code": "PC", "name": "Process C"}]}, headers=boss)
    assert save_process.status_code == 200
    # Placed by ADMIN on a process: it joins the list.
    res = client.put("/api/v1/users/alice01/position", json={"team": "A", "part": "P1", "process": "PA"},
                     headers=boss)
    assert res.status_code == 200
    url = "/api/v1/personnel/VH000002"

    def put(**body: object) -> Any:
        return client.put(url, json=body, headers=boss)

    person = next(p for p in client.get("/api/v1/personnel", headers=boss).json()["personnel"] if p["employee_no"] == "VH000002")
    assert (person["processes"], person["part"]) == (["PA"], "P1")
    res = put(processes=["PA", "PC"])
    assert res.status_code == 422 and res.json()["code"] == "PROCESSES_NOT_IN_PART"
    res = put(processes=["PB"], process="PA")
    assert res.status_code == 422 and res.json()["code"] == "PROCESS_NOT_IN_LIST"
    # The current process follows the list; an empty list means no process.
    assert (put(processes=["pb", "pa"]).json()["process"], put(processes=["PB"]).json()["process"]) == ("PA", "PB")
    res = put(processes=[])
    assert res.status_code == 200 and (res.json()["processes"], res.json()["process"]) == ([], "")
    res = client.put("/api/v1/users/alice01/position", json={"process": "PC"}, headers=boss)
    assert res.status_code == 422 and res.json()["code"] == "PROCESSES_NOT_IN_PART"
    # A Viewer is not held to the part (they see the whole part and only read).
    assert put(role="VIEWER", processes=["PC"]).status_code == 200


def test_common_items(client: TestClient, migrated: str) -> None:
    async def add_items() -> None:
        engine = create_engine(migrated)
        async with engine.begin() as conn:
            await conn.execute(insert(Item), [{"item": "QCOM0001"}, {"item": "QCOM0002"}])
        await engine.dispose()

    asyncio.run(add_items())
    boss, _ = login(client, "boss01")
    make_org(client, boss)
    lec, _ = login(client, "lec03")
    alice, _ = login(client, "alice01")
    client.put("/api/v1/users/lec03/role", json={"role": "LEC"}, headers=boss)
    url = "/api/v1/common-items"
    # Not placed yet: no department to mark for.
    assert client.put(f"{url}/QCOM0001", json={}, headers=lec).json()["code"] == "COMMON_NO_DEPARTMENT"
    client.put("/api/v1/users/lec03/position", json={"team": "A"}, headers=boss)
    client.put("/api/v1/users/alice01/position", json={"team": "A", "process": "PA"}, headers=boss)
    res = client.put(f"{url}/qcom0001", json={}, headers=lec)
    assert res.status_code == 200 and res.json()["dept_code"] == "T1" and res.json()["marked_by"] == "VH000004"
    assert client.put(f"{url}/QCOM0001", json={"dept_code": "T2"}, headers=lec).status_code == 403
    assert client.put(f"{url}/QNONE", json={}, headers=lec).json()["code"] == "COMMON_INVALID"
    assert client.put(f"{url}/QCOM0002", json={}, headers=alice).status_code == 403
    # The engineer sees the department's list; the super admin marks for any department.
    assert [r["item_code"] for r in client.get(url, headers=alice).json()["items"]] == ["QCOM0001"]
    assert client.put(f"{url}/QCOM0002", json={"dept_code": "T2"}, headers=boss).status_code == 200
    assert len(client.get(url, headers=boss).json()["items"]) == 2
    assert client.delete(f"{url}/QCOM0001", headers=lec).status_code == 204
    assert client.get(url, headers=lec).json()["items"] == []


def test_role_changes_are_kept(client: TestClient) -> None:
    boss, _ = login(client, "boss01")
    alice, _ = login(client, "alice01")
    client.put("/api/v1/users/alice01/role", json={"role": "LEC"}, headers=boss)
    client.put("/api/v1/users/alice01/role", json={"role": "LEC"}, headers=boss)  # no change
    client.delete("/api/v1/users/alice01/role", headers=boss)
    changes = client.get("/api/v1/users/role-history", headers=boss).json()["changes"]
    assert [(c["field"], c["old_value"], c["new_value"], c["changed_by"]) for c in changes] == [
        ("role", "LEC", "REQUESTOR", "VH000001"), ("role", "REQUESTOR", "LEC", "VH000001")]
    assert client.get("/api/v1/users/role-history", headers=alice).status_code == 403
