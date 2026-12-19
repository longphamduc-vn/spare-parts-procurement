"""A first release on an empty database, set up in the order of Settings through the API:
Processes → Organisation → People → Equipment → Models → Contacts → Users & roles.

At each step the out-of-order and broken rows are refused with their code, and nothing used by a
later step can be deleted from under it.
"""

from collections.abc import Iterator
from dataclasses import replace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.settings import Settings
from tests.fakes import SimSso
from tests.test_users_api import fake_ems, login

M = "/api/v1/master"
H = dict[str, str]
EM_201 = "FABMTL21101101"  # factory FA, shop B, group line MTL, floor 2, line #201


@pytest.fixture
def client(settings: Settings, migrated: str) -> Iterator[TestClient]:
    app_settings = replace(settings, super_admins=("boss01",), mail_domains=("example.com",))
    with TestClient(create_app(app_settings, Authenticator(settings.auth, sso=SimSso(), ems=fake_ems))) as c:
        yield c


def post(c: TestClient, h: H, url: str, body: dict[str, Any], status: int = 200) -> Any:
    res = c.post(url, json=body, headers=h)
    assert res.status_code == status, res.text
    return res.json() if res.content else None


def codes(body: dict[str, Any]) -> set[tuple[str, str]]:
    return {(e["key"], e["code"]) for e in body["errors"]}


def processes(c: TestClient, boss: H) -> None:
    post(c, boss, f"{M}/processes/bulk", {"upserts": [{"code": "PA", "name": "Press"}, {"code": "PB", "name": "Bond"}]})


def organisation(c: TestClient, boss: H) -> None:
    nodes = [{"code": "PL", "level": "PLANT"}, {"code": "D1", "level": "DEPARTMENT", "parent_code": "PL"},
             {"code": "T1", "level": "TEAM", "parent_code": "D1", "processes": ["PA", "PB"]},
             {"code": "P1", "level": "PART", "parent_code": "T1", "processes": ["PA"]}]
    post(c, boss, "/api/v1/org/bulk", {"upserts": nodes})


def person(no: str, **more: Any) -> dict[str, Any]:
    return {"employee_no": no, "name": f"Person {no}", "team": "T1", "part": "P1", "processes": ["PA"], "process": "PA", **more}


def test_setup_in_order_and_each_link_is_checked(client: TestClient) -> None:
    c = client
    boss, _ = login(c, "boss01")

    # 1. Organisation before its processes: a team cannot run a process that does not exist.
    body = post(c, boss, "/api/v1/org/bulk", {"upserts": [{"code": "PL", "level": "PLANT"},
                                                          {"code": "D1", "level": "DEPARTMENT", "parent_code": "PL"},
                                                          {"code": "T1", "level": "TEAM", "parent_code": "D1", "processes": ["PA"]}]},
                status=422)
    assert codes(body) == {("T1", "UNKNOWN_REFERENCE")}
    processes(c, boss)
    organisation(c, boss)
    # A part runs only processes of its team; a node needs a parent of the level above.
    body = post(c, boss, "/api/v1/org/bulk", {"upserts": [{"code": "P2", "level": "PART", "parent_code": "D1"}]}, status=422)
    assert codes(body) == {("P2", "INVALID")}

    # 2. People sit on a node of the tree, with processes of their part.
    body = post(c, boss, "/api/v1/personnel/batch", {"upserts": [person("E9", team="T9")]}, status=422)
    assert codes(body) == {("E9", "TEAM_UNKNOWN"), ("E9", "PART_NOT_IN_TEAM")}
    body = post(c, boss, "/api/v1/personnel/batch", {"upserts": [person("E9", processes=["PB"], process="PB")]}, status=422)
    assert codes(body) == {("E9", "PROCESSES_NOT_IN_PART")}
    post(c, boss, "/api/v1/personnel/batch", {"upserts": [person("E1"), person("E2", role="LEC", part="")]})

    # 3. Equipment: a known team and process; the line comes from the code.
    body = post(c, boss, f"{M}/equipment/bulk", {"upserts": [
        {"em_no": EM_201, "process_code": "PZ", "team_code": "T9", "machine": "Press"}]}, status=422)
    assert codes(body) == {(EM_201, "UNKNOWN_REFERENCE")}
    post(c, boss, f"{M}/equipment/bulk", {"upserts": [{"em_no": EM_201, "process_code": "PA", "team_code": "T1", "machine": "Press"}]})
    lines = c.get(f"{M}/lines", headers=boss).json()["items"]
    assert [(x["id"], x["processes"], x["teams"]) for x in lines] == [("#201", ["PA"], ["T1"])]

    # 4. Models: on a line of the equipment, for a process the line runs.
    res = c.post(f"{M}/production-models/bulk", json={"upserts": [
        {"line_id": "#299", "process_code": "PA", "model_code": "M1"},
        {"line_id": "#201", "process_code": "PB", "model_code": "M1"},
    ]}, headers=boss)
    assert res.status_code == 422 and res.json()["code"] == "MODELS_INVALID"
    assert {e["code"] for e in res.json()["errors"]} == {"LINE_UNKNOWN", "PROCESS_NOT_ON_LINE"}
    res = c.post(f"{M}/production-models/bulk", json={"upserts": [
        {"line_id": "#201", "process_code": "PA", "model_code": "M1"},
        {"line_id": "#201", "process_code": "PA", "model_code": "M2", "is_planned": False},
    ]}, headers=boss)
    assert res.status_code == 204, res.text

    # 5. Contacts: a person with at least one known task, addresses inside the company.
    res = c.put("/api/v1/contacts/E1", json={"duties": []}, headers=boss)
    assert res.status_code == 422
    res = c.put("/api/v1/contacts/E1", json={"duties": ["QUOTE"], "contact_cc": "x@gmail.com"}, headers=boss)
    assert res.json()["code"] == "MAIL_OUTSIDE_COMPANY"
    assert c.put("/api/v1/contacts/E1", json={"duties": ["ASSIGN", "QUOTE"]}, headers=boss).status_code == 200

    # 6. Users & roles: a role only for someone in People.
    assert c.put("/api/v1/users/nobody99/role", json={"role": "LEC"}, headers=boss).json()["code"] == "USER_NOT_FOUND"

    # Nothing in use can be deleted from under a later step.
    body = post(c, boss, f"{M}/processes/bulk", {"deletes": ["PA"]}, status=422)
    assert codes(body) == {("PA", "IN_USE")}
    message = body["errors"][0]["message"]
    assert "EM No" in message and "line models" in message
    body = post(c, boss, "/api/v1/org/bulk", {"deletes": ["T1"]}, status=422)
    assert ("T1", "IN_USE") in codes(body)
    body = post(c, boss, f"{M}/equipment/bulk", {"deletes": [EM_201]}, status=422)
    assert codes(body) == {(EM_201, "IN_USE")}  # its line has models for PA
    body = post(c, boss, f"{M}/equipment/bulk", {"upserts": [
        {"em_no": EM_201, "process_code": "PB", "team_code": "T1", "machine": "Press"}]}, status=422)
    assert codes(body) == {(EM_201, "IN_USE")}  # moving it to PB leaves the PA models without a line
