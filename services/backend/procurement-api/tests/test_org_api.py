"""The organisation tree (/api/v1/org): levels, budget, processes, deletes, rights, old list shapes."""

from collections.abc import Iterator
from dataclasses import replace

import pytest
from ems_auth import EmsUser
from fastapi.testclient import TestClient

from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.settings import Settings
from tests.fakes import SimSso, sso_login

USERS = {
    "boss01": EmsUser("boss01", "1", "VH000001", "Boss", "D1", "Maintenance", "20001"),
    "lec01": EmsUser("lec01", "3", "VH000003", "Lec", "D1", "Maintenance", "20001"),
    "adm01": EmsUser("adm01", "4", "VH000004", "Adm", "D1", "Maintenance", "20001"),
    "alice01": EmsUser("alice01", "2", "VH000002", "Alice", "D1", "Maintenance", "20001"),
}
ORG, M = "/api/v1/org", "/api/v1/master"
H = dict[str, str]


@pytest.fixture
def client(settings: Settings, migrated: str) -> Iterator[TestClient]:
    app = create_app(replace(settings, super_admins=("boss01",), enforce_scopes=True),
                     Authenticator(settings.auth, sso=SimSso(), ems=lambda _s, _a, sso_id: USERS[sso_id.lower()]))
    with TestClient(app) as c:
        yield c


def login(c: TestClient, name: str) -> H:
    res = sso_login(c, name)
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


def save(c: TestClient, h: H, nodes: list[dict] | None = None, deletes: list[str] | None = None,
         status: int = 200) -> dict:
    res = c.post(f"{ORG}/bulk", json={"upserts": nodes or [], "deletes": deletes or []}, headers=h)
    assert res.status_code == status, res.text
    return res.json()


def nodes(c: TestClient, h: H) -> dict[str, dict]:
    res = c.get(ORG, headers=h)
    assert res.status_code == 200, res.text
    return {n["code"]: n for n in res.json()["items"]}


def codes(body: dict) -> set[tuple]:
    return {(e["key"], e["field"], e["code"]) for e in body["errors"]}


def node(code: str, level: str, parent: str | None = None, **extra: object) -> dict:
    return {"code": code, "level": level, "parent_code": parent, **extra}


TREE = [
    node("20001", "PLANT"),
    node("D1", "DEPARTMENT", "20001"),
    node("D2", "DEPARTMENT", "20001"),
    node("T1", "TEAM", "D1", processes=["PB", "PA", "PC"]),
    node("T2", "TEAM", "D2", processes=["PA"]),
    node("P1", "PART", "T1", processes=["PA", "PB"]),
    node("U1", "UNIT", "P1", processes=["PA"]),
]


def seed(c: TestClient, h: H) -> None:
    res = c.post(f"{M}/processes/bulk", json={"upserts": [{"code": p, "name": p} for p in ("PA", "PB", "PC")]},
                 headers=h)
    assert res.status_code == 200, res.text
    save(c, h, TREE)


def test_tree_derives_team_department_budget_and_process_order(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed(client, boss)
    tree = nodes(client, boss)
    assert list(tree) == ["20001", "D1", "D2", "T1", "T2", "P1", "U1"]  # top down
    assert tree["U1"]["team_code"] == "T1" and tree["U1"]["dept_code"] == "D1"
    # A team keeps its order; a part follows its team's order; a department shows its teams'.
    assert tree["T1"]["processes"] == ["PB", "PA", "PC"]
    assert tree["P1"]["processes"] == ["PB", "PA"]
    assert tree["D1"]["processes"] == ["PB", "PA", "PC"]
    # No budget set: the team's; a part may spend its department's.
    assert tree["U1"]["effective_budget_code"] == "T1"
    save(client, boss, [{**node("P1", "PART", "T1"), "budget_code": "D1"}])
    tree = nodes(client, boss)
    assert tree["P1"]["effective_budget_code"] == "D1" and tree["U1"]["effective_budget_code"] == "D1"
    # A team may spend another team's budget of the same plant.
    save(client, boss, [{**node("T1", "TEAM", "D1"), "budget_code": "T2"}])
    assert nodes(client, boss)["T1"]["effective_budget_code"] == "T2"
    # processes left out are kept.
    assert tree["P1"]["own_processes"] == ["PA", "PB"]


def test_rules_of_the_tree(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed(client, boss)
    body = save(client, boss, [
        node("X1", "PLANT", "20001"),
        node("X2", "TEAM", "20001"),
        node("X3", "PART", None),
        node("X4", "WING", "D1"),
        node("X5", "UNIT", "P1", budget_code="D2"),  # a department not above it
        node("X6", "PART", "T1", processes=["PZ"]),
        node("X7", "PART", "T2", processes=["PB"]),
        node("D3", "DEPARTMENT", "20001", processes=["PA"]),
    ], status=422)
    assert body["code"] == "ORG_INVALID"
    assert codes(body) == {
        ("X1", "parent_code", "INVALID"), ("X2", "parent_code", "INVALID"), ("X3", "parent_code", "REQUIRED"),
        ("X4", "level", "INVALID"), ("X5", "budget_code", "INVALID"), ("X6", "processes", "UNKNOWN_REFERENCE"),
        ("X6", "processes", "OUTSIDE_TEAM"), ("X7", "processes", "OUTSIDE_TEAM"), ("D3", "processes", "INVALID"),
    }
    assert "X1" not in nodes(client, boss)  # all or nothing
    # A team losing a process its part uses is refused too.
    body = save(client, boss, [node("T1", "TEAM", "D1", processes=["PC"])], status=422)
    assert codes(body) == {("P1", "processes", "OUTSIDE_TEAM"), ("U1", "processes", "OUTSIDE_TEAM")}


def test_delete_needs_the_node_unused(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed(client, boss)
    body = save(client, boss, deletes=["P1", "NOPE"], status=422)
    assert codes(body) == {("P1", None, "IN_USE"), ("NOPE", None, "NOT_FOUND")}
    assert any("U1" in e["message"] for e in body["errors"] if e["key"] == "P1")
    # With its children in the same batch it goes, and their processes with them.
    assert set(save(client, boss, deletes=["P1", "U1"])["deleted"]) == {"P1", "U1"}
    assert set(nodes(client, boss)) == {"20001", "D1", "D2", "T1", "T2"}
    res = client.post(f"{M}/processes/bulk", json={"deletes": ["PC"]}, headers=boss)
    assert res.status_code == 422 and "1 organisation nodes" in res.text


def test_changed_by_someone_else(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed(client, boss)
    read = nodes(client, boss)["T2"]
    save(client, boss, [{**read, "note": "first"}])
    body = save(client, boss, [{**read, "note": "second"}], status=422)
    assert codes(body) == {("T2", None, "CONFLICT")}


def test_rights(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed(client, boss)
    for name, role in (("lec01", "LEC"), ("adm01", "ADMIN")):
        login(client, name)
        assert client.put(f"/api/v1/users/{name}/role", json={"role": role}, headers=boss).status_code == 200
    lec, admin, alice = login(client, "lec01"), login(client, "adm01"), login(client, "alice01")
    assert client.put("/api/v1/users/lec01/position", json={"team": "T1"}, headers=boss).status_code == 200
    lec = login(client, "lec01")
    assert client.get(ORG, headers=alice).status_code == 200
    assert client.post(f"{ORG}/bulk", json={"upserts": []}, headers=alice).status_code == 403
    # ADMIN: any node, the budget too.
    save(client, admin, [node("D3", "DEPARTMENT", "20001"), {**node("T2", "TEAM", "D2"), "budget_code": "D2"}])
    # LEC: teams, parts and units of their department; no department, no other department, no budget.
    save(client, lec, [node("T3", "TEAM", "D1")])
    body = save(client, lec, [node("D4", "DEPARTMENT", "20001"), node("T4", "TEAM", "D2")], deletes=["T2"],
                status=422)
    assert codes(body) == {("D4", None, "OUT_OF_SCOPE"), ("T4", None, "OUT_OF_SCOPE"), ("T2", None, "OUT_OF_SCOPE")}
    res = client.post(f"{ORG}/bulk", json={"upserts": [{**node("T3", "TEAM", "D1"), "budget_code": "D1"}]},
                      headers=lec)
    assert res.status_code == 403 and res.json()["code"] == "BUDGET_EDIT_FORBIDDEN"


def test_old_list_shapes_come_from_the_tree(client: TestClient) -> None:
    boss = login(client, "boss01")
    seed(client, boss)
    teams = {t["id"]: t for t in client.get(f"{M}/teams", headers=boss).json()["items"]}
    assert teams["T1"]["dept_code"] == "D1" and teams["T1"]["processes"] == ["PB", "PA", "PC"]
    assert teams["T1"]["name"] == "T1"
    parts = client.get(f"{M}/parts", headers=boss).json()["items"]
    assert [(p["code"], p["team"]) for p in parts] == [("P1", "T1")]
    units = client.get(f"{M}/units", headers=boss).json()["items"]
    assert [(u["code"], u["part"], u["processes"]) for u in units] == [("U1", "P1", ["PA"])]
    assert [d["code"] for d in client.get(f"{M}/departments", headers=boss).json()["items"]] == ["D1", "D2"]
    assert client.post(f"{M}/teams/bulk", json={"upserts": []}, headers=boss).status_code == 404
