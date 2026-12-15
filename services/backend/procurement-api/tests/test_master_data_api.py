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
    save(c, h, "lines", [{"id": "#201", "factory_id": "fa", "processes": "PA; pb"}])


# Factory HW, zone B, group line MTL, floor 2, line 1 (hex): line #201.
EM_201 = "HWBMTL21EC0101"


def seed_em(c: TestClient, h: dict[str, str]) -> None:
    """``seed`` plus team T1 (Budget Team B1) for EM Nos."""
    seed(c, h)
    save(c, h, "teams", [{"code": "T1", "name": "Team 1", "budget_code": "B1", "budget_name": "Budget One"}])


def test_batch_add_change_delete(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed(client, boss)
    procs = items(client, boss, "processes")
    assert [p["code"] for p in procs] == ["PA", "PB"]
    assert procs[0]["updated_by"] == "boss01"
    line = items(client, boss, "lines")[0]
    assert (line["factory_id"], line["processes"]) == ("FA", ["PA", "PB"])

    body = save(client, boss, "teams", [{"code": "t1", "name": "Team 1", "processes": ["PA"],
                                         "lines": "#201"}])
    assert body == {"created": ["T1"], "updated": [], "deleted": []}
    team = items(client, boss, "teams")[0]
    body = save(client, boss, "teams", [{**team, "location": "Floor 2"}])
    assert body["updated"] == ["T1"]
    assert save(client, boss, "teams", deletes=["T1"])["deleted"] == ["T1"]
    assert items(client, boss, "teams") == []


def test_rejected_batch_saves_nothing_and_names_each_cell(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed_em(client, boss)
    body = save(client, boss, "em-nos", [
        {"em_no": EM_201, "process": "PA", "team": "T1"},  # fine
        {"em_no": "HWBMTL29EC0101", "process": "PC", "team": "T9"},  # line #209 is unknown too
        {"em_no": ""},
    ], status=422)
    assert body["code"] == "MASTER_DATA_INVALID"
    assert codes(body) == {
        ("HWBMTL29EC0101", "process", "UNKNOWN_REFERENCE"), ("HWBMTL29EC0101", "line", "UNKNOWN_REFERENCE"),
        ("HWBMTL29EC0101", "team", "UNKNOWN_REFERENCE"), ("", "em_no", "REQUIRED"), ("", "team", "REQUIRED"),
    }
    assert items(client, boss, "em-nos") == []  # all or nothing

    body = save(client, boss, "processes", [{"code": "X", "name": ""}, {"code": "x", "name": "Y"}],
                status=422)
    assert codes(body) == {("X", "name", "REQUIRED"), ("X", "code", "DUPLICATE")}


def test_references_follow_the_batch(client: TestClient) -> None:
    boss = login(client, "boss01")
    # A process and the line using it, in two kinds: the process first.
    save(client, boss, "processes", [{"code": "PC", "name": "Dip"}])
    save(client, boss, "lines", [{"id": "#601", "processes": ["PC"]}])
    save(client, boss, "teams", [{"code": "T2", "name": "Team 2", "lines": ["#601"]}])
    body = save(client, boss, "teams", [{"code": "T3", "name": "team 2"}], status=422)
    assert codes(body) == {("T3", "name", "DUPLICATE")}


def test_in_use_cannot_be_deleted(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed_em(client, boss)
    save(client, boss, "em-nos", [{"em_no": EM_201, "process": "PA", "team": "T1"}])
    body = save(client, boss, "processes", deletes=["PA"], status=422)
    assert codes(body) == {("PA", None, "IN_USE")}
    assert "line #201" in body["errors"][0]["message"]
    assert "1 EM No" in body["errors"][0]["message"]
    body = save(client, boss, "lines", deletes=["#201", "#404"], status=422)
    assert codes(body) == {("#201", None, "IN_USE"), ("#404", None, "NOT_FOUND")}
    # Free it in the same batch: the line no longer runs PB, then PB can go.
    save(client, boss, "lines", [{"id": "#201", "processes": ["PA"]}])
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
    # A part's own processes are checked like a unit's.
    assert codes(body) == {("70009", "team", "UNKNOWN_REFERENCE"), ("70009", "name", "DUPLICATE"),
                           ("70009", "processes", "UNKNOWN_REFERENCE")}
    save(client, boss, "parts", [{"code": "70001", "name": "Alpha", "team": "T1", "processes": "PA",
                                  "lead_employee_id": "vh900004"}])
    assert items(client, boss, "parts")[0]["lead_employee_id"] == "VH900004"

    # No unit yet: the part keeps the processes it was given.
    assert items(client, boss, "parts")[0]["processes"] == ["PA"]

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
    """A part with units takes theirs; a part with none keeps its own; a team takes its parts'."""
    boss = login(client, "boss01")
    seed(client, boss)
    save(client, boss, "processes", [{"code": "PC", "name": "Process C"}])
    save(client, boss, "teams", [{"code": "T1", "name": "Team 1", "processes": ["PC"]}])
    save(client, boss, "parts", [{"code": "P1", "name": "Part 1", "team": "T1", "processes": ["PC"]},
                                 {"code": "P2", "name": "Part 2", "team": "T1"}])
    assert [p["processes"] for p in items(client, boss, "parts")] == [["PC"], []]
    assert items(client, boss, "teams")[0]["processes"] == ["PC"]
    save(client, boss, "units", [{"code": "U1", "name": "Unit 1", "part": "P1", "processes": ["PB", "PA"]},
                                 {"code": "U2", "name": "Unit 2", "part": "P1", "processes": ["PA"]},
                                 {"code": "U3", "name": "Unit 3", "part": "P2", "processes": ["PC"]}])
    assert [p["processes"] for p in items(client, boss, "parts")] == [["PB", "PA"], ["PC"]]
    assert items(client, boss, "teams")[0]["processes"] == ["PB", "PA", "PC"]
    # A unit moves or goes: the part and the team follow on the same save.
    save(client, boss, "units", deletes=["U1"])
    save(client, boss, "units", [{"code": "U3", "name": "Unit 3", "part": "P1", "processes": ["PC"]}])
    # P2 has no unit left: it keeps what it had.
    assert [p["processes"] for p in items(client, boss, "parts")] == [["PA", "PC"], ["PC"]]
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


def test_em_no_code_decoding() -> None:
    from procurement_api.em_no_code import EmNoParts, decode

    assert decode(EM_201) == EmNoParts(factory="HW", zone="B", group_line="MTL", floor="2", line="#201")
    assert decode("HW1MTL2AEC0101").line == "#210"
    assert decode("HWBMTL3FEC0101").line == "#315"


EM_FIELDS = {"em_no", "factory", "zone", "group_line", "floor", "line", "shop", "process", "model_product",
             "machine", "unit", "assembly", "element", "maker", "team", "budget_code", "budget_name",
             "created_at", "updated_at"}


def test_em_no_fields_come_from_the_code(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed_em(client, boss)
    save(client, boss, "lines", [{"id": "#210", "processes": ["PA"]}])
    # What the client sends for the derived fields is overwritten.
    save(client, boss, "em-nos", [{"em_no": "hwbmtl2aec0101", "factory": "XX", "zone": "Q", "group_line": "ZZZ",
                                   "floor": "9", "line": "#999", "shop": "S1", "process": "pa", "team": "t1",
                                   "machine": "Press"}])
    row = items(client, boss, "em-nos")[0]
    assert set(row) == EM_FIELDS
    assert {k: row[k] for k in ("em_no", "factory", "zone", "group_line", "floor", "line", "shop", "process",
                                "team", "machine")} == {
        "em_no": "HWBMTL2AEC0101", "factory": "HW", "zone": "B", "group_line": "MTL", "floor": "2",
        "line": "#210", "shop": "S1", "process": "PA", "team": "T1", "machine": "Press"}


def test_em_no_code_errors(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed_em(client, boss)
    body = save(client, boss, "em-nos", [
        {"em_no": em_no, "process": "PA", "team": "T1"}
        for em_no in ("HWBMTL21EC010", "1WBMTL21EC0101", "HWBMT121EC0101", "HWBMTL2GEC0101", "HWBMTL20EC0101")
    ], status=422)
    assert codes(body) == {
        ("HWBMTL21EC010", "em_no", "EM_NO_FORMAT"), ("1WBMTL21EC0101", "em_no", "EM_NO_FORMAT"),
        ("HWBMT121EC0101", "em_no", "EM_NO_FORMAT"), ("HWBMTL2GEC0101", "em_no", "EM_NO_LINE_CODE"),
        ("HWBMTL20EC0101", "em_no", "EM_NO_LINE_CODE"),
    }


def test_em_no_team_and_process_on_line(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed_em(client, boss)
    save(client, boss, "processes", [{"code": "PC", "name": "Process C"}])
    body = save(client, boss, "em-nos", [{"em_no": EM_201, "process": "PC"}], status=422)
    # Line #201 runs PA and PB only; the team is required.
    assert codes(body) == {(EM_201, "team", "REQUIRED"), (EM_201, "process", "PROCESS_NOT_ON_LINE")}
    save(client, boss, "em-nos", [{"em_no": EM_201, "process": "PB", "team": "T1"}])
    body = save(client, boss, "teams", deletes=["T1"], status=422)
    assert codes(body) == {("T1", None, "IN_USE")}
    assert "1 EM No" in body["errors"][0]["message"]


def test_em_no_budget_team(client: TestClient) -> None:
    boss, alice = login(client, "boss01"), login(client, "alice01")  # alice: Engineer
    seed_em(client, boss)
    save(client, alice, "em-nos", [{"em_no": EM_201, "process": "PA", "team": "T1"}])
    row = items(client, alice, "em-nos")[0]
    assert (row["budget_code"], row["budget_name"]) == ("B1", "Budget One")  # the team's
    # Another Budget Team needs master.budget.edit; sending back the stored one is fine.
    res = client.post(f"{M}/em-nos/bulk", json={"upserts": [{**row, "budget_code": "B9"}]}, headers=alice)
    assert res.status_code == 403 and res.json()["code"] == "BUDGET_EDIT_FORBIDDEN"
    save(client, alice, "em-nos", [{**row, "shop": "S2"}])
    save(client, boss, "em-nos", [{**items(client, boss, "em-nos")[0], "budget_code": "B9", "budget_name": "Nine"}])
    # Left out: the stored one stays; empty: back to the team's, which anyone may do.
    save(client, alice, "em-nos", [{"em_no": EM_201, "process": "PA", "team": "T1", "shop": "S3"}])
    assert items(client, alice, "em-nos")[0]["budget_code"] == "B9"
    save(client, alice, "em-nos", [{"em_no": EM_201, "process": "PA", "team": "T1", "budget_code": "",
                                    "budget_name": ""}])
    assert (items(client, alice, "em-nos")[0]["budget_code"], items(client, alice, "em-nos")[0]["budget_name"]) == (
        "B1", "Budget One")


@pytest.fixture
def scoped(settings: Settings, migrated: str) -> Iterator[TestClient]:
    app = create_app(replace(settings, super_admins=("boss01",), enforce_scopes=True),
                     Authenticator(settings.auth, sso=SimSso(), ems=lambda _s, _a, sso_id: USERS[sso_id.lower()]))
    with TestClient(app) as c:
        yield c


def test_em_no_scope_of_engineer_and_lec(scoped: TestClient) -> None:
    c, boss = scoped, login(scoped, "boss01")
    save(c, boss, "departments", [{"code": "D1", "name": "Tech 1"}, {"code": "D2", "name": "Tech 2"}])
    seed(c, boss)
    save(c, boss, "teams", [{"code": "A", "name": "Alpha", "dept_code": "D1"},
                            {"code": "C", "name": "Gamma", "dept_code": "D1"},
                            {"code": "B", "name": "Beta", "dept_code": "D2"}])
    alice, lec = login(c, "alice01"), login(c, "lec01")
    assert c.put("/api/v1/users/lec01/role", json={"role": "APPROVER"}, headers=boss).status_code == 200
    for name in ("alice01", "lec01"):
        assert c.put(f"/api/v1/users/{name}/position", json={"team": "Alpha"}, headers=boss).status_code == 200

    def em(code: str, team: str) -> dict[str, str]:
        return {"em_no": code, "process": "PA", "team": team}

    # The Engineer: their team only.
    save(c, alice, "em-nos", [em(EM_201, "A")])
    body = save(c, alice, "em-nos", [em("HWBMTL21EC0102", "C")], status=422)
    assert codes(body) == {("HWBMTL21EC0102", "team", "OUT_OF_SCOPE")}
    # The LEC: the teams of their department.
    save(c, lec, "em-nos", [em("HWBMTL21EC0102", "C")])
    body = save(c, lec, "em-nos", [em("HWBMTL21EC0103", "B")], status=422)
    assert codes(body) == {("HWBMTL21EC0103", "team", "OUT_OF_SCOPE")}
    # Stored rows of other teams are neither moved nor deleted.
    save(c, boss, "em-nos", [em("HWBMTL21EC0103", "B")])
    body = save(c, alice, "em-nos", [em("HWBMTL21EC0102", "A")], deletes=["HWBMTL21EC0103"], status=422)
    assert codes(body) == {("HWBMTL21EC0102", None, "OUT_OF_SCOPE"), ("HWBMTL21EC0103", None, "OUT_OF_SCOPE")}
    assert save(c, lec, "em-nos", deletes=["HWBMTL21EC0102"])["deleted"] == ["HWBMTL21EC0102"]
