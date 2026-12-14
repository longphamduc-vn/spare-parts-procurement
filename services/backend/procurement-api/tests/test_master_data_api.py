"""Master data (processes, lines, teams, EM Nos): batches, checks, rights."""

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
    "lec01": EmsUser("lec01", "3", "VH000003", "Lec", "D1", "Maintenance", "20001"),
    "adm01": EmsUser("adm01", "4", "VH000004", "Adm", "D1", "Maintenance", "20001"),
}
M = "/api/v1/master"


@pytest.fixture
def client(settings: Settings, migrated: str) -> Iterator[TestClient]:
    def fake_ems(_s: requests.Session, _a: AuthSettings, sso_id: str) -> EmsUser:
        if sso_id.lower() not in USERS:
            raise LoginError("EMS_USER_NOT_FOUND", "no such user", status_code=401)
        return USERS[sso_id.lower()]

    auth = settings.auth
    app = create_app(replace(settings, auth=auth, super_admins=("boss01",)),
                     Authenticator(auth, sso=SimSso(), ems=fake_ems))
    with TestClient(app) as c:
        yield c


def login(c: TestClient, name: str) -> dict[str, str]:
    res = sso_login(c, name)
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


def save(c: TestClient, h: dict[str, str], kind: str, upserts: list[dict] | None = None,
         deletes: list[str] | None = None, status: int = 200) -> dict:
    res = c.post(f"{M}/{kind}/bulk", json={"upserts": upserts or [], "deletes": deletes or []},
                 headers=h)
    assert res.status_code == status, res.text
    return res.json()


def items(c: TestClient, h: dict[str, str], kind: str) -> list[dict]:
    res = c.get(f"{M}/{kind}", headers=h)
    assert res.status_code == 200, res.text
    return res.json()["items"]


def codes(body: dict) -> set[tuple]:
    return {(e["key"], e["field"], e["code"]) for e in body["errors"]}


def seed(c: TestClient, h: dict[str, str]) -> None:
    save(c, h, "processes", [{"code": "pa", "name": "Process A", "sort_order": 1},
                             {"code": "PB", "name": "Process B bonding", "sort_order": 2}])
    save(c, h, "lines", [{"id": "Line #201", "factory_id": "fa", "processes": "PA; pb"}])


def test_batch_add_change_delete(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed(client, boss)
    procs = items(client, boss, "processes")
    assert [p["code"] for p in procs] == ["PA", "PB"]
    assert procs[0]["updated_by"] == "boss01"
    line = items(client, boss, "lines")[0]
    assert (line["factory_id"], line["processes"]) == ("FA", ["PA", "PB"])

    body = save(client, boss, "teams", [{"code": "t1", "name": "Team 1", "processes": ["PA"],
                                         "lines": "Line #201"}])
    assert body == {"created": ["T1"], "updated": [], "deleted": []}
    team = items(client, boss, "teams")[0]
    body = save(client, boss, "teams", [{**team, "location": "Floor 2"}])
    assert body["updated"] == ["T1"]
    assert save(client, boss, "teams", deletes=["T1"])["deleted"] == ["T1"]
    assert items(client, boss, "teams") == []


def test_rejected_batch_saves_nothing_and_names_each_cell(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed(client, boss)
    body = save(client, boss, "em-nos", [
        {"em_no": "FAPA201", "process": "PA", "line": "Line #201"},  # fine
        {"em_no": "FAPC201", "process": "PC", "line": "Line #999", "status": "BROKEN"},
        {"em_no": ""},
    ], status=422)
    assert body["code"] == "MASTER_DATA_INVALID"
    assert codes(body) == {
        ("FAPC201", "process", "UNKNOWN_REFERENCE"), ("FAPC201", "line", "UNKNOWN_REFERENCE"),
        ("FAPC201", "status", "INVALID"), ("", "em_no", "REQUIRED"),
    }
    assert items(client, boss, "em-nos") == []  # all or nothing

    body = save(client, boss, "processes", [{"code": "X", "name": ""}, {"code": "x", "name": "Y"}],
                status=422)
    assert codes(body) == {("X", "name", "REQUIRED"), ("X", "code", "DUPLICATE")}


def test_references_follow_the_batch(client: TestClient) -> None:
    boss = login(client, "boss01")
    # A process and the line using it, in two kinds: the process first.
    save(client, boss, "processes", [{"code": "PC", "name": "Dip"}])
    save(client, boss, "lines", [{"id": "Line #601", "processes": ["PC"]}])
    save(client, boss, "teams", [{"code": "T2", "name": "Team 2", "lines": ["Line #601"]}])
    body = save(client, boss, "teams", [{"code": "T3", "name": "team 2"}], status=422)
    assert codes(body) == {("T3", "name", "DUPLICATE")}


def test_in_use_cannot_be_deleted(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed(client, boss)
    save(client, boss, "em-nos", [{"em_no": "FAPA201", "process": "PA", "line": "Line #201"}])
    body = save(client, boss, "processes", deletes=["PA"], status=422)
    assert codes(body) == {("PA", None, "IN_USE")}
    assert "line Line #201" in body["errors"][0]["message"]
    assert "1 EM No" in body["errors"][0]["message"]
    body = save(client, boss, "lines", deletes=["Line #201", "Line #404"], status=422)
    assert codes(body) == {("Line #201", None, "IN_USE"), ("Line #404", None, "NOT_FOUND")}
    # Free it in the same batch: the line no longer runs PB, then PB can go.
    save(client, boss, "lines", [{"id": "Line #201", "processes": ["PA"]}])
    assert save(client, boss, "processes", deletes=["PB"])["deleted"] == ["PB"]


def test_changed_by_someone_else(client: TestClient) -> None:
    boss = login(client, "boss01")
    save(client, boss, "processes", [{"code": "PD", "name": "Process D"}])
    read = items(client, boss, "processes")[0]
    save(client, boss, "processes", [{**read, "name": "Lamination 2"}])
    body = save(client, boss, "processes", [{**read, "name": "Old copy"}], status=422)
    assert codes(body) == {("PD", None, "CONFLICT")}
    fresh = items(client, boss, "processes")[0]
    assert save(client, boss, "processes", [{**fresh, "name": "Lam"}])["updated"] == ["PD"]


def test_rights(client: TestClient) -> None:
    assert client.get(f"{M}/processes").status_code == 401
    boss = login(client, "boss01")
    for name, role in (("lec01", "APPROVER"), ("adm01", "ADMIN")):
        assert client.put(f"/api/v1/users/{name}/role", json={"role": role}, headers=boss).status_code == 200
    engineer, lec, admin = login(client, "alice01"), login(client, "lec01"), login(client, "adm01")
    assert client.get(f"{M}/lines", headers=engineer).status_code == 200

    def can_save(h: dict[str, str], kind: str) -> bool:
        res = client.post(f"{M}/{kind}/bulk", json={"upserts": []}, headers=h)
        assert res.status_code in (200, 403), res.text
        return res.status_code == 200

    # docs/plans/permissions-plan.md: processes and lines ADMIN; teams, parts, units LEC;
    # EM Nos LEC and Engineers. The super admin saves everything.
    kinds = ("processes", "lines", "teams", "parts", "units", "em-nos")
    assert [can_save(admin, k) for k in kinds] == [True, True, False, False, False, False]
    assert [can_save(lec, k) for k in kinds] == [False, False, True, True, True, True]
    assert [can_save(engineer, k) for k in kinds] == [False, False, False, False, False, True]
    assert all(can_save(boss, k) for k in kinds)
    res = client.post(f"{M}/lines/bulk", json={"upserts": []}, headers=engineer)
    assert res.json()["code"] == "PERMISSION_DENIED"


def test_team_part_unit(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed(client, boss)
    save(client, boss, "teams", [{"code": "T1", "name": "ACME Tech", "department": "ACME Tech"}])
    body = save(client, boss, "parts", [
        {"code": "70001", "name": "Alpha", "team": "T1", "processes": "PA"},
        {"code": "70009", "name": "alpha", "team": "T9", "processes": ["PC"]},
    ], status=422)
    # Part processes are derived from the units: what is sent is ignored, not checked.
    assert codes(body) == {("70009", "team", "UNKNOWN_REFERENCE"), ("70009", "name", "DUPLICATE")}
    save(client, boss, "parts", [{"code": "70001", "name": "Alpha", "team": "T1", "processes": "PA",
                                  "lead_employee_id": "vh900004"}])
    assert items(client, boss, "parts")[0]["lead_employee_id"] == "VH900004"

    assert items(client, boss, "parts")[0]["processes"] == []

    body = save(client, boss, "units", [{"code": "70002", "name": "Alpha A1", "part": "79999"},
                                        {"code": "70003", "name": "Alpha A2", "processes": ["PZ"]}], status=422)
    assert codes(body) == {("70002", "part", "UNKNOWN_REFERENCE"), ("70003", "part", "REQUIRED"),
                           ("70003", "processes", "UNKNOWN_REFERENCE")}
    save(client, boss, "units", [{"code": "70002", "name": "Alpha A1", "part": "70001", "processes": "pb, PA",
                                  "department": "ACME Tech Alpha Unit A1", "lead_employee_id": "VH900031"}])
    unit = items(client, boss, "units")[0]
    assert (unit["part"], unit["lead_employee_id"], unit["processes"]) == ("70001", "VH900031", ["PB", "PA"])

    assert codes(save(client, boss, "parts", deletes=["70001"], status=422)) == {("70001", None, "IN_USE")}
    assert codes(save(client, boss, "teams", deletes=["T1"], status=422)) == {("T1", None, "IN_USE")}
    body = save(client, boss, "processes", deletes=["PA"], status=422)
    assert "unit Alpha A1" in body["errors"][0]["message"]


def test_part_and_team_processes_are_derived_from_units(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed(client, boss)
    save(client, boss, "processes", [{"code": "PC", "name": "Process C"}])
    save(client, boss, "teams", [{"code": "T1", "name": "Team 1", "processes": ["PC"]}])
    save(client, boss, "parts", [{"code": "P1", "name": "Part 1", "team": "T1", "processes": ["PC"]},
                                 {"code": "P2", "name": "Part 2", "team": "T1"}])
    assert [p["processes"] for p in items(client, boss, "parts")] == [[], []]
    assert items(client, boss, "teams")[0]["processes"] == []
    save(client, boss, "units", [{"code": "U1", "name": "Unit 1", "part": "P1", "processes": ["PB", "PA"]},
                                 {"code": "U2", "name": "Unit 2", "part": "P1", "processes": ["PA"]},
                                 {"code": "U3", "name": "Unit 3", "part": "P2", "processes": ["PC"]}])
    assert [p["processes"] for p in items(client, boss, "parts")] == [["PB", "PA"], ["PC"]]
    assert items(client, boss, "teams")[0]["processes"] == ["PB", "PA", "PC"]
    # A unit moves or goes: the part and the team follow on the same save.
    save(client, boss, "units", deletes=["U1"])
    save(client, boss, "units", [{"code": "U3", "name": "Unit 3", "part": "P1", "processes": ["PC"]}])
    assert [p["processes"] for p in items(client, boss, "parts")] == [["PA", "PC"], []]
    assert items(client, boss, "teams")[0]["processes"] == ["PA", "PC"]


def test_budget_team_needs_master_budget_edit(client: TestClient) -> None:
    boss = login(client, "boss01")
    for name, role in (("lec01", "APPROVER"), ("adm01", "ADMIN")):
        assert client.put(f"/api/v1/users/{name}/role", json={"role": role}, headers=boss).status_code == 200
    lec, admin = login(client, "lec01"), login(client, "adm01")
    save(client, lec, "teams", [{"code": "T1", "name": "Team 1"}])
    team = items(client, lec, "teams")[0]
    assert (team["budget_code"], team["budget_name"], team["ems_budget_code"]) == ("", "", "")
    # The LEC saves the team again with the Budget Team read (or left out), not a new one.
    save(client, lec, "teams", [{**team, "location": "Floor 1"}])
    save(client, lec, "teams", [{"code": "T1", "name": "Team 1", "location": "Floor 2"}])
    res = client.post(f"{M}/teams/bulk", json={"upserts": [{**items(client, lec, "teams")[0],
                                                            "budget_code": "70001"}]}, headers=lec)
    assert res.status_code == 403 and res.json()["code"] == "BUDGET_EDIT_FORBIDDEN"
    # ADMIN changes it on its own route; the LEC may not.
    url = f"{M}/teams/T1/budget"
    body = {"budget_code": "70001", "budget_name": "Budget Alpha"}
    assert client.put(url, json=body, headers=lec).status_code == 403
    res = client.put(url, json=body, headers=admin)
    assert res.status_code == 200 and (res.json()["budget_code"], res.json()["updated_by"]) == ("70001", "adm01")
    assert client.put(f"{M}/parts/P9/budget", json=body, headers=admin).status_code == 404
    # The super admin may change it in a batch too.
    save(client, boss, "teams", [{**items(client, boss, "teams")[0], "budget_name": "Budget A"}])
    assert items(client, boss, "teams")[0]["budget_name"] == "Budget A"


def test_department_search_runs_the_workflow(client: TestClient) -> None:
    import httpx

    from procurement_api.directory import OpsflowDirectory

    sent: list[dict] = []

    def engine(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/v1/workflows/department-directory-search/runs":
            sent.append(__import__("json").loads(request.content))
            return httpx.Response(200, json={"run_id": "r1", "status": "success"})
        if request.url.path == "/api/v1/runs/r1/result":
            return httpx.Response(200, json={"ems_departments": [
                {"department_code": "70002", "name": "ACME Tech Alpha Unit A1", "budget_code": "70001"},
                {"department_code": "70002", "name": "duplicate"},
                {"name": "no code"},
            ]})
        return httpx.Response(404)

    client.app.state.directory = OpsflowDirectory("http://engine.test", "k",  # type: ignore[attr-defined]
                                                  transport=httpx.MockTransport(engine))
    boss = login(client, "boss01")
    res = client.post(f"{M}/departments/ems/search", json={"department": "ab"}, headers=boss)
    assert res.status_code == 422 and res.json()["code"] == "SEARCH_CRITERIA_REQUIRED"
    res = client.post(f"{M}/departments/ems/search", json={"department": "ACME Tech"}, headers=boss)
    assert res.status_code == 200, res.text
    res_code = client.post(f"{M}/departments/ems/search", json={"department_code": "70002"}, headers=boss)
    assert res_code.status_code == 200, res_code.text
    assert [b["inputs"] for b in sent] == [{"department": "ACME Tech"}, {"department_code": "70002"}]
    # Each run says who asked, by doing what (OpsFlow Portal).
    assert {(b["context"]["actor_id"], b["context"]["actor_name"]) for b in sent} == {("boss01", "VH000001 Boss")}
    deps = res.json()["departments"]
    assert [(d["department_code"], d["budget_code"]) for d in deps] == [("70002", "70001")]
    alice = login(client, "alice01")
    assert client.post(f"{M}/departments/ems/search", json={"department": "ACME"},
                       headers=alice).status_code == 403


def test_departments(client: TestClient) -> None:
    boss = login(client, "boss01")
    body = save(client, boss, "departments", [{"code": "tech-1", "name": "Tech Team 1"},
                                              {"code": "X", "name": "Bad", "kind": "OTHER"}], status=422)
    assert codes(body) == {("X", "kind", "INVALID")}
    save(client, boss, "departments", [{"code": "tech-1", "name": "Tech Team 1"},
                                       {"code": "PURCHASE", "name": "Purchase Team", "kind": "support"}])
    assert [(d["code"], d["kind"]) for d in items(client, boss, "departments")] == [("PURCHASE", "SUPPORT"), ("TECH-1", "TECH")]
    # A team belongs to a known department.
    body = save(client, boss, "teams", [{"code": "T1", "name": "Alpha", "dept_code": "TECH-9"}], status=422)
    assert codes(body) == {("T1", "dept_code", "UNKNOWN_REFERENCE")}
    save(client, boss, "teams", [{"code": "T1", "name": "Alpha", "dept_code": "tech-1"}])
    assert items(client, boss, "teams")[0]["dept_code"] == "TECH-1"
    # A department with teams is not deleted.
    body = save(client, boss, "departments", deletes=["TECH-1"], status=422)
    assert codes(body) == {("TECH-1", None, "IN_USE")}
