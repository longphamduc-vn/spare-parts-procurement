"""Master data (processes, lines, EM Nos): batches, checks, rights. The organisation: test_org_api.py."""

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
ORG = "/api/v1/org"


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


def save_org(c: TestClient, h: dict[str, str], nodes: list[dict] | None = None,
             deletes: list[str] | None = None, status: int = 200) -> dict:
    res = c.post(f"{ORG}/bulk", json={"upserts": nodes or [], "deletes": deletes or []}, headers=h)
    assert res.status_code == status, res.text
    return res.json()


def tree(*teams: tuple[str, str]) -> list[dict]:
    """Plant PL, departments D1 and D2, and the given (team, department) pairs running PA."""
    return [{"code": "PL", "level": "PLANT"},
            {"code": "D1", "level": "DEPARTMENT", "parent_code": "PL"},
            {"code": "D2", "level": "DEPARTMENT", "parent_code": "PL"},
            *({"code": t, "level": "TEAM", "parent_code": d, "processes": ["PA"]} for t, d in teams)]


def codes(body: dict) -> set[tuple]:
    return {(e["key"], e["field"], e["code"]) for e in body["errors"]}


def seed(c: TestClient, h: dict[str, str]) -> None:
    save(c, h, "processes", [{"code": "pa", "name": "Process A"},
                             {"code": "PB", "name": "Process B bonding"}])
    save(c, h, "lines", [{"id": "#201", "factory_id": "fa", "processes": "PA; pb", "models": "A1, a2; A1"}])


# Factory HW, shop B, group line MTL, floor 2, line 1 (hex): line #201.
EM_201 = "HWBMTL21EC0101"


def seed_em(c: TestClient, h: dict[str, str]) -> None:
    """``seed`` plus team T1 (its budget: T1) for EM Nos."""
    seed(c, h)
    save_org(c, h, tree(("T1", "D1")))


def test_batch_add_change_delete(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed(client, boss)
    procs = items(client, boss, "processes")
    assert [p["code"] for p in procs] == ["PA", "PB"]
    assert procs[0]["updated_by"] == "VH000001"  # the employee number, as v7 keeps it
    line = items(client, boss, "lines")[0]
    assert (line["factory_id"], line["processes"], line["models"]) == ("FA", ["PA", "PB"], ["A1", "a2"])
    body = save(client, boss, "lines", [{**line, "floor": "2"}])
    assert body == {"created": [], "updated": ["#201"], "deleted": []}
    assert save(client, boss, "lines", deletes=["#201"])["deleted"] == ["#201"]
    assert items(client, boss, "lines") == []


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

    # docs/plans/permissions-plan.md: processes and lines ADMIN; EM Nos LEC and Engineers. The
    # super admin saves everything.
    kinds = ("processes", "lines", "em-nos")
    assert [can_save(admin, k) for k in kinds] == [True, True, False]
    assert [can_save(lec, k) for k in kinds] == [False, False, True]
    assert [can_save(engineer, k) for k in kinds] == [False, False, True]
    assert all(can_save(boss, k) for k in kinds)
    res = client.post(f"{M}/lines/bulk", json={"upserts": []}, headers=engineer)
    assert res.json()["code"] == "PERMISSION_DENIED"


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


def test_em_no_code_decoding() -> None:
    from procurement_api.em_no_code import EmNoParts, decode

    assert decode(EM_201) == EmNoParts(factory="HW", shop="B", group_line="MTL", floor="2", line="#201")
    assert decode("HW1MTL2AEC0101").line == "#210"
    assert decode("HWBMTL3FEC0101").line == "#315"


EM_FIELDS = {"em_no", "factory", "group_line", "floor", "line", "shop", "process",
             "machine", "unit", "assembly", "element", "maker", "team", "budget_code", "budget_name",
             "created_at", "updated_at"}


def test_em_no_fields_come_from_the_code(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed_em(client, boss)
    save(client, boss, "lines", [{"id": "#210", "processes": ["PA"]}])
    # What the client sends for the derived fields is overwritten.
    save(client, boss, "em-nos", [{"em_no": "hwbmtl2aec0101", "factory": "XX", "group_line": "ZZZ",
                                   "floor": "9", "line": "#999", "shop": "S1", "process": "pa", "team": "t1",
                                   "machine": "Press"}])
    row = items(client, boss, "em-nos")[0]
    assert set(row) == EM_FIELDS
    assert {k: row[k] for k in ("em_no", "factory", "group_line", "floor", "line", "shop", "process",
                                "team", "machine")} == {
        "em_no": "HWBMTL2AEC0101", "factory": "HW", "group_line": "MTL", "floor": "2",
        "line": "#210", "shop": "B", "process": "PA", "team": "T1", "machine": "Press"}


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
    body = save_org(client, boss, deletes=["T1"], status=422)
    assert codes(body) == {("T1", None, "IN_USE")}
    assert "1 EM No" in body["errors"][0]["message"]


def test_em_no_budget_team(client: TestClient) -> None:
    boss, alice = login(client, "boss01"), login(client, "alice01")  # alice: Engineer
    seed_em(client, boss)
    save(client, alice, "em-nos", [{"em_no": EM_201, "process": "PA", "team": "T1"}])
    row = items(client, alice, "em-nos")[0]
    assert (row["budget_code"], row["budget_name"]) == ("T1", "")  # the team's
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
        "T1", "")


@pytest.fixture
def scoped(settings: Settings, migrated: str) -> Iterator[TestClient]:
    app = create_app(replace(settings, super_admins=("boss01",), enforce_scopes=True),
                     Authenticator(settings.auth, sso=SimSso(), ems=lambda _s, _a, sso_id: USERS[sso_id.lower()]))
    with TestClient(app) as c:
        yield c


def test_em_no_scope_of_engineer_and_lec(scoped: TestClient) -> None:
    c, boss = scoped, login(scoped, "boss01")
    seed(c, boss)
    save_org(c, boss, tree(("A", "D1"), ("C", "D1"), ("B", "D2")))
    alice, lec = login(c, "alice01"), login(c, "lec01")
    assert c.put("/api/v1/users/lec01/role", json={"role": "APPROVER"}, headers=boss).status_code == 200
    for name in ("alice01", "lec01"):
        assert c.put(f"/api/v1/users/{name}/position", json={"team": "A"}, headers=boss).status_code == 200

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
