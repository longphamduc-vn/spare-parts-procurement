"""People (Settings > People): CRUD, EMS directory search / load / refresh through ops-workflow,
login link, roles. ops-workflow is faked with an httpx MockTransport."""

import json
from collections.abc import Iterator
from dataclasses import replace
from typing import Any

import httpx
import pytest
import requests
from ems_auth import EmsUser, LoginError
from fastapi.testclient import TestClient

from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.directory import OpsflowDirectory
from procurement_api.settings import AuthSettings, Settings
from tests.fakes import SimSso, sso_login

USERS = {
    "boss01": EmsUser("boss01", "1", "VH000001", "Boss", "D1", "Maintenance", "20001"),
    "alice01": EmsUser("alice01", "2", "VH000002", "Alice", "D1", "Maintenance", "20001"),
}
ENGINE = "http://engine.test"


def row(no: str, name: str, mail: str, dept: str = "Maintenance", code: str = "D1") -> dict[str, str]:
    """A row of the ems_employees dataset (employee-directory-* workflows)."""
    return {"employee_no": no, "name": name, "email": mail, "phone": "0900", "title": "Engineer",
            "department": dept, "department_code": code, "ems_user_id": no[-3:],
            "ems_person_id": "9" + no[-3:], "enabled_flag": "C"}


DIRECTORY = [
    row("VH000002", "Alice", "alice01@corp.test"),
    row("VH000003", "Bob", "bob02@corp.test"),
    row("VH000004", "Carol", "carol03@corp.test", dept="Purchasing", code="D2"),
]


class FakeEngine:
    """ops-workflow: runs employee-directory-search (filtered DIRECTORY) and serves the
    ems_employees dataset. ``fail`` makes the next runs fail with that step error."""

    def __init__(self) -> None:
        self.searches: list[dict[str, str]] = []
        self.dataset = [dict(r, _synced_at="2026-12-05T00:30:00+00:00") for r in DIRECTORY]
        self.fail: dict[str, str] | None = None
        self.keys: set[str] = set()
        self._results: dict[str, list[dict[str, str]]] = {}

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.keys.add(request.headers.get("X-API-Key", ""))
        path = request.url.path
        if request.method == "POST" and path == "/api/v1/workflows/employee-directory-search/runs":
            assert request.url.params.get("wait") == "60"
            inputs = json.loads(request.content)["inputs"]
            self.searches.append(inputs)
            run_id = f"run_{len(self.searches)}"
            if self.fail:
                return httpx.Response(202, json={"run_id": run_id, "status": "failed"})
            name = inputs.get("employee_name", "").lower()
            dept = inputs.get("department", "")
            self._results[run_id] = [r for r in DIRECTORY
                                     if name in r["name"].lower() and dept in r["department"]]
            return httpx.Response(202, json={"run_id": run_id, "status": "success"})
        if path.endswith("/result"):
            run_id = path.split("/")[-2]
            return httpx.Response(200, json={"ems_employees": self._results[run_id]})
        if path.endswith("/steps"):
            return httpx.Response(200, json=[
                {"step_id": "check_criteria", "status": "success", "error": None},
                {"step_id": "search", "status": "failed", "error": self.fail},
            ])
        if path == "/api/v1/datasets/ems_employees":
            return httpx.Response(200, json={"dataset": "ems_employees", "items": self.dataset,
                                             "next_cursor": None, "count": len(self.dataset)})
        return httpx.Response(404, json={"detail": "Not Found"})


@pytest.fixture
def engine() -> FakeEngine:
    return FakeEngine()


@pytest.fixture
def client(settings: Settings, migrated: str, engine: FakeEngine) -> Iterator[TestClient]:
    def fake_ems(_s: requests.Session, _a: AuthSettings, sso_id: str) -> EmsUser:
        if sso_id.lower() not in USERS:
            raise LoginError("EMS_USER_NOT_FOUND", "no such user", status_code=401,
                             step="ems_login")
        return USERS[sso_id.lower()]

    auth = settings.auth
    app_settings = replace(settings, auth=auth, super_admins=("boss01",))
    directory = OpsflowDirectory(ENGINE, "engine-key", transport=httpx.MockTransport(engine))
    app = create_app(app_settings, Authenticator(auth, sso=SimSso(), ems=fake_ems), directory=directory)
    with TestClient(app) as c:
        yield c


def login(c: TestClient, name: str) -> dict[str, str]:
    res = sso_login(c, name)
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


PERSON = {"employee_no": "vh000009", "name": "Dave", "role": "lec", "process": "PA",
          "team": "Team 2", "sso_id": "Dave09"}


def test_crud_and_validation(client: TestClient) -> None:
    boss = login(client, "boss01")
    res = client.post("/api/v1/personnel", json=PERSON, headers=boss)
    assert res.status_code == 201, res.text
    body = res.json()
    assert (body["employee_no"], body["role"], body["sso_id"]) == ("VH000009", "LEC", "dave09")
    assert (body["source"], body["part"]) == ("MANUAL", "")  # no part yet: the whole team
    assert body["app_role"] == "REQUESTOR"  # default role of the login

    assert client.post("/api/v1/personnel", json=PERSON, headers=boss).json()["code"] == \
        "EMPLOYEE_EXISTS"
    bad = client.post("/api/v1/personnel", json={**PERSON, "employee_no": "X1", "role": "BOSS"},
                      headers=boss)
    assert bad.status_code == 422 and bad.json()["code"] == "PERSONNEL_ROLE_INVALID"

    res = client.put("/api/v1/personnel/VH000009", json={"team": "Team 3", "is_active": False},
                     headers=boss)
    assert res.status_code == 200, res.text
    assert (res.json()["team"], res.json()["is_active"], res.json()["name"]) == \
        ("Team 3", False, "Dave")

    assert client.delete("/api/v1/personnel/vh000009", headers=boss).status_code == 204
    assert client.get("/api/v1/personnel", headers=boss).json()["personnel"] == []
    assert client.delete("/api/v1/personnel/vh000009", headers=boss).status_code == 404


def test_a_login_name_links_one_person(client: TestClient) -> None:
    boss = login(client, "boss01")
    assert client.post("/api/v1/personnel", json=PERSON, headers=boss).status_code == 201
    twin = client.post("/api/v1/personnel", json={**PERSON, "employee_no": "VH000010"}, headers=boss)
    assert twin.status_code == 409 and twin.json()["code"] == "SSOID_TAKEN"
    other = {**PERSON, "employee_no": "VH000010", "sso_id": "erin10"}
    assert client.post("/api/v1/personnel", json=other, headers=boss).status_code == 201
    res = client.put("/api/v1/personnel/VH000010", json={"sso_id": "DAVE09"}, headers=boss)
    assert res.status_code == 409 and res.json()["code"] == "SSOID_TAKEN"
    assert client.put("/api/v1/personnel/VH000009", json={"sso_id": "dave09"}, headers=boss).status_code == 200


def test_reading_needs_a_login_and_changes_need_admin(client: TestClient) -> None:
    assert client.get("/api/v1/personnel").status_code == 401
    alice = login(client, "alice01")
    res = client.get("/api/v1/personnel", headers=alice)
    assert res.status_code == 200
    assert res.json()["roles"] == ["ENGINEER", "LEC", "LEADER", "TECHNICIAN"]
    assert client.post("/api/v1/personnel", json=PERSON, headers=alice).status_code == 403
    assert client.post("/api/v1/personnel/ems/search", json={"employee_name": "a"},
                       headers=alice).status_code == 403


def test_bulk_adds_new_people_and_overwrites_on_request(client: TestClient) -> None:
    boss = login(client, "boss01")
    items = [PERSON, {**PERSON, "employee_no": "VH000010", "name": "Eve"}]
    res = client.post("/api/v1/personnel/bulk", json={"items": items}, headers=boss).json()
    assert res == {"created": ["VH000009", "VH000010"], "updated": [], "skipped": []}
    again = [{**PERSON, "name": "Dave B"}]
    res = client.post("/api/v1/personnel/bulk", json={"items": again}, headers=boss).json()
    assert res["skipped"] == ["VH000009"]
    res = client.post("/api/v1/personnel/bulk", json={"items": again, "overwrite": True},
                      headers=boss).json()
    assert res["updated"] == ["VH000009"]
    names = {p["employee_no"]: p["name"] for p in
             client.get("/api/v1/personnel", headers=boss).json()["personnel"]}
    assert names == {"VH000009": "Dave B", "VH000010": "Eve"}


def test_ems_search_marks_people_in_the_list(client: TestClient, engine: FakeEngine) -> None:
    boss = login(client, "boss01")
    empty = client.post("/api/v1/personnel/ems/search", json={}, headers=boss)
    assert empty.status_code == 422 and empty.json()["code"] == "SEARCH_CRITERIA_REQUIRED"

    client.post("/api/v1/personnel", json={**PERSON, "employee_no": "VH000003", "name": "Bob"},
                headers=boss)
    res = client.post("/api/v1/personnel/ems/search", json={"department": "Maintenance"},
                      headers=boss)
    assert res.status_code == 200, res.text
    found = {e["employee_no"]: e for e in res.json()["employees"]}
    assert set(found) == {"VH000002", "VH000003"}
    assert found["VH000003"]["in_list"] is True
    assert found["VH000002"]["in_list"] is False
    assert found["VH000002"]["sso_id"] == "alice01"
    # Through ops-workflow's workflow, with procurement-api's engine key; empty criteria dropped.
    assert engine.searches == [{"department": "Maintenance"}]
    assert engine.keys == {"engine-key"}


def test_ems_import_then_refresh(client: TestClient, engine: FakeEngine) -> None:
    boss = login(client, "boss01")
    found = client.post("/api/v1/personnel/ems/search", json={"department": "Maintenance"},
                        headers=boss).json()["employees"]
    res = client.post(
        "/api/v1/personnel/ems/import",
        json={"employees": found, "role": "ENGINEER", "process": "PE", "team": "PE/PF"},
        headers=boss,
    )
    assert res.status_code == 200, res.text
    assert res.json()["created"] == ["VH000002", "VH000003"]

    people = {p["employee_no"]: p for p in
              client.get("/api/v1/personnel", headers=boss).json()["personnel"]}
    alice = people["VH000002"]
    assert (alice["source"], alice["sso_id"], alice["team"], alice["process"]) == \
        ("EMS", "alice01", "PE/PF", "PE")
    assert alice["email"] == "alice01@corp.test" and alice["ems_synced_at"]

    # Workflow fields stay; EMS fields follow EMS on a refresh.
    assert client.put("/api/v1/personnel/VH000002", json={"team": "Team 9"},
                      headers=boss).status_code == 200
    # EMS data is not edited by hand (the same value back is fine).
    locked = client.put("/api/v1/personnel/VH000002", json={"phone": "old"}, headers=boss)
    assert locked.status_code == 422 and locked.json()["code"] == "EMS_FIELD_LOCKED"
    assert client.put("/api/v1/personnel/VH000002", json={"email": "alice01@corp.test"},
                      headers=boss).status_code == 200
    # Bob left EMS: no longer in the directory dataset.
    engine.dataset = [r for r in engine.dataset if r["employee_no"] != "VH000003"]
    # Alice's phone changed in EMS.
    engine.dataset = [{**r, "phone": "0911"} if r["employee_no"] == "VH000002" else r for r in engine.dataset]
    engine.searches.clear()
    res = client.post("/api/v1/personnel/ems/refresh", headers=boss)
    assert res.status_code == 200, res.text
    assert res.json() == {"departments": ["D1"], "updated": ["VH000002"],
                          "not_found": ["VH000003"],
                          "directory_synced_at": "2026-12-05T00:30:00+00:00"}
    assert engine.searches == []  # a refresh reads the dataset: no search, no EMS call
    alice = next(p for p in client.get("/api/v1/personnel", headers=boss).json()["personnel"]
                 if p["employee_no"] == "VH000002")
    assert (alice["team"], alice["phone"]) == ("Team 9", "0911")


def test_person_shows_the_app_role_and_login_links_the_person(client: TestClient) -> None:
    boss = login(client, "boss01")
    client.post("/api/v1/personnel", json={"employee_no": "VH000002", "name": "Alice"},
                headers=boss)
    client.post("/api/v1/personnel", json={"employee_no": "VH000001", "name": "Boss"},
                headers=boss)
    assert client.put("/api/v1/users/alice01/role", json={"role": "APPROVER"},
                      headers=boss).status_code == 200
    login(client, "alice01")  # links VH000002 -> alice01 (EMS employee number)
    login(client, "boss01")
    people = {p["employee_no"]: p for p in
              client.get("/api/v1/personnel", headers=boss).json()["personnel"]}
    assert (people["VH000002"]["sso_id"], people["VH000002"]["app_role"]) == \
        ("alice01", "APPROVER")
    assert people["VH000002"]["app_role_granted"] is True
    assert people["VH000001"]["is_super_admin"] is True
    assert people["VH000001"]["app_role"] == "ADMIN"




def test_failed_search_keeps_the_engine_error_code(client: TestClient, engine: FakeEngine) -> None:
    boss = login(client, "boss01")
    engine.fail = {"kind": "auth", "code": "SSO_NOT_LOGGED_IN",
                   "message": "EMS login failed (sso_token): nobody is logged in to SSO"}
    res = client.post("/api/v1/personnel/ems/search", json={"employee_no": "VH000002"},
                      headers=boss)
    assert res.status_code == 502
    assert res.json()["code"] == "SSO_NOT_LOGGED_IN"
    assert "nobody is logged in" in res.json()["detail"]

    engine.fail = {"kind": "validation", "code": "ASSERTION_FAILED", "message": "3+ characters"}
    res = client.post("/api/v1/personnel/ems/search", json={"employee_no": "VH"}, headers=boss)
    assert (res.status_code, res.json()["code"]) == (422, "SEARCH_CRITERIA_REQUIRED")


async def test_engine_down_and_dataset_pages() -> None:
    def down(_r: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused")

    from procurement_api.directory import EmployeeSearch
    from procurement_api.errors import AppError

    with pytest.raises(AppError) as exc:
        await OpsflowDirectory(ENGINE, "k", transport=httpx.MockTransport(down)).search(
            EmployeeSearch(employee_no="VH000002"))
    assert (exc.value.code, exc.value.status_code) == ("OPSFLOW_UNAVAILABLE", 503)

    pages: dict[str | None, dict[str, Any]] = {
        None: {"items": [dict(DIRECTORY[0], _synced_at="2026-12-01T00:00:00+00:00")],
               "next_cursor": "c1"},
        "c1": {"items": [dict(DIRECTORY[1], _synced_at="2026-12-04T00:00:00+00:00"),
                         {"employee_no": ""}], "next_cursor": None},
    }

    def paged(r: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=pages[r.url.params.get("cursor")])

    snap = await OpsflowDirectory(ENGINE, "k", transport=httpx.MockTransport(paged)).dataset()
    assert [e.employee_no for e in snap.employees] == ["VH000002", "VH000003"]
    assert snap.employees[0].sso_id == "alice01"
    assert snap.synced_at == "2026-12-04T00:00:00+00:00"
