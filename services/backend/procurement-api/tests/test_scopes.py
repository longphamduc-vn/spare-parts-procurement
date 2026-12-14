"""Scopes of the permission table applied to data (scopes.py, docs/plans/permissions-plan.md step 7).

Departments T1 (team Alpha "A": processes PA, PB; part P1) and T2 (team Beta "B").
"""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
from dataclasses import replace
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert

from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.db import create_engine
from procurement_api.models import Item
from procurement_api.settings import Settings
from tests.fakes import SimSso
from tests.test_users_api import fake_ems, login, make_org

R = "/api/v1/requisitions"
H = dict[str, str]


@pytest.fixture
def client(settings: Settings, migrated: str) -> Iterator[TestClient]:
    app_settings = replace(settings, super_admins=("boss01",), enforce_scopes=True)

    async def add_items() -> None:
        engine = create_engine(migrated)
        async with engine.begin() as conn:
            await conn.execute(insert(Item), [{"item": "QCOM0001"}, {"item": "QONE0001"}])
        await engine.dispose()

    asyncio.run(add_items())
    with TestClient(create_app(app_settings, Authenticator(settings.auth, sso=SimSso(), ems=fake_ems))) as c:
        yield c


@pytest.fixture
def org(client: TestClient) -> dict[str, H]:
    boss, _ = login(client, "boss01")
    make_org(client, boss)
    people: dict[str, H] = {"boss": boss}
    for name, role, place in (
        ("lec03", "APPROVER", {"team": "Alpha"}),
        ("alice01", None, {"team": "Alpha", "part": "P1", "process": "PA"}),
        ("bob02", None, {"team": "Alpha", "process": "PB"}),
        ("carl04", None, {"team": "Beta", "process": "PA"}),
        ("dave05", "AUDITOR", {"team": "Alpha", "part": "P1"}),
    ):
        people[name], _ = login(client, name)
        if role:
            assert client.put(f"/api/v1/users/{name}/role", json={"role": role}, headers=boss).status_code == 200
        assert client.put(f"/api/v1/users/{name}/position", json=place, headers=boss).status_code == 200
    return people


def req(rid: str, **extra: object) -> dict[str, object]:
    return {"id": rid, "itemCode": "QONE0001", "title": "Sensor", "quantity": 1, "status": "SUBMITTED",
            "processStep": "PA", "createdAt": "2026-12-10T08:00:00Z", **extra}


def create(c: TestClient, h: H, doc: dict[str, object]) -> Any:
    return c.post(R, json={"requisitions": [doc]}, headers=h)


def ids(c: TestClient, h: H, **params: object) -> set[str]:
    res = c.get(R, params=params, headers=h)
    assert res.status_code == 200, res.text
    return {r["requisition"]["id"] for r in res.json()["items"]}


def test_requisitions_follow_team_part_process_and_department(client: TestClient, org: dict[str, H]) -> None:
    alice, bob, carl, lec = org["alice01"], org["bob02"], org["carl04"], org["lec03"]
    # Engineers register for their team (filled in when left out) and their process.
    res = create(client, alice, req("R-A1"))
    assert res.status_code == 201, res.text
    assert res.json()["items"][0]["requisition"]["team"] == "A"
    assert create(client, alice, req("R-X", team="B")).json()["code"] == "REQUISITION_OUT_OF_SCOPE"
    assert create(client, alice, req("R-X", processStep="PB")).status_code == 403
    # Another process only for items the LEC marked common in the department.
    assert client.put("/api/v1/common-items/QCOM0001", json={}, headers=lec).status_code == 200
    assert create(client, alice, req("R-A2", processStep="PB", itemCode="QCOM0001")).status_code == 201
    assert create(client, bob, req("R-B1", processStep="PB")).status_code == 201
    assert create(client, carl, req("R-C1")).status_code == 201

    # Reading: team (engineers), department (LEC), part of the Lead (or the team), everything (admin).
    assert ids(client, alice) == ids(client, bob) == {"R-A1", "R-A2", "R-B1"}
    assert ids(client, carl) == {"R-C1"}
    assert ids(client, lec) == {"R-A1", "R-A2", "R-B1"}
    assert ids(client, org["dave05"]) == {"R-A1", "R-A2"}
    assert ids(client, org["dave05"], wide=True) == {"R-A1", "R-A2", "R-B1"}
    assert ids(client, org["boss"]) == {"R-A1", "R-A2", "R-B1", "R-C1"}
    assert client.get(f"{R}/R-A1", headers=carl).status_code == 404

    # The LEC of T1 does not review a requisition of T2.
    step = {"action": "REQUEST_INFO", "role": "REVIEWER", "stage": "LEC", "note": "?"}
    res = client.post(f"{R}/R-C1/review", json={"version": 1, "event": step}, headers=lec)
    assert res.status_code == 404
    assert client.post(f"{R}/R-A1/review", json={"version": 1, "event": step}, headers=lec).status_code == 200
    # A requestor moves their requisition only to a process they may register for.
    res = client.put(f"{R}/R-B1", json={"version": 1, "requisition": req("R-B1", processStep="PA", team="A")},
                     headers=bob)
    assert res.json()["code"] == "REQUISITION_OUT_OF_SCOPE"


def test_replenishment_rules_follow_team_and_process(client: TestClient, org: dict[str, H]) -> None:
    alice, carl = org["alice01"], org["carl04"]
    url = "/api/v1/replenishment/rules"

    def rule(rid: str, **extra: object) -> dict[str, object]:
        return {"document": {"id": rid, "itemCode": "QONE0001", "team": "A", "processStep": "PA",
                             "orderQty": 1, "minStock": 1, **extra}}

    assert client.put(f"{url}/r1", json=rule("r1"), headers=alice).status_code == 200
    assert client.put(f"{url}/r2", json=rule("r2", team="B"), headers=alice).json()["code"] == \
        "REPLENISHMENT_OUT_OF_SCOPE"
    assert client.put(f"{url}/r3", json=rule("r3", processStep="PB"), headers=alice).status_code == 403
    assert client.put(f"{url}/r4", json=rule("r4", team="B"), headers=carl).status_code == 200
    assert [d["document"]["id"] for d in client.get(url, headers=carl).json()["items"]] == ["r4"]
    # carl may not change Alpha's rule, even naming his own team.
    res = client.put(f"{url}/r1", json={**rule("r1", team="B"), "version": 1}, headers=carl)
    assert res.status_code == 403


def test_lec_keeps_teams_and_parts_of_their_department(client: TestClient, org: dict[str, H]) -> None:
    lec, m = org["lec03"], "/api/v1/master"
    res = client.post(f"{m}/teams/bulk", json={"upserts": [{"code": "G", "name": "Gamma"}]}, headers=lec)
    assert res.status_code == 200, res.text
    teams = {t["code"]: t for t in client.get(f"{m}/teams", headers=lec).json()["items"]}
    assert teams["G"]["dept_code"] == "T1"
    for body in ({"upserts": [{"code": "H", "name": "Eta", "dept_code": "T2"}]}, {"deletes": ["B"]},
                 ):
        res = client.post(f"{m}/teams/bulk", json=body, headers=lec)
        assert res.status_code == 422 and "OUT_OF_SCOPE" in res.text
    res = client.post(f"{m}/parts/bulk", json={"upserts": [{"code": "P9", "name": "Nine", "team": "B"}]},
                      headers=lec)
    assert res.status_code == 422 and "OUT_OF_SCOPE" in res.text


def test_fields_kept_by_one_role(client: TestClient, org: dict[str, H]) -> None:
    alice, lec = org["alice01"], org["lec03"]
    assert create(client, alice, req("R-F1", usageStart="2027-01-05")).status_code == 201

    def save(h: H, version: int, **fields: object) -> Any:
        return client.put(f"{R}/R-F1", json={"version": version,
                                              "requisition": req("R-F1", team="A", usageStart="2027-01-05",
                                                                 **fields)}, headers=h)

    res = save(alice, 1, etd="2027-01-01")
    assert res.status_code == 403 and res.json()["code"] == "REQUISITION_FIELD_FORBIDDEN"
    assert save(lec, 1, etd="2027-01-01", eta="2027-01-03").status_code == 200
    res = client.put(f"{R}/R-F1", json={"version": 2, "requisition": req(
        "R-F1", team="A", usageStart="2027-02-01", etd="2027-01-01", eta="2027-01-03")}, headers=lec)
    assert res.status_code == 403 and "usageStart" in res.text
    # The engineer changes their usage plan, leaving the LEC's dates as they are.
    assert save(alice, 2, usageEnd="2027-01-20", etd="2027-01-01", eta="2027-01-03").status_code == 200


def test_lec_keeps_people_of_their_department(client: TestClient, org: dict[str, H]) -> None:
    lec, boss, p = org["lec03"], org["boss"], "/api/v1/personnel"
    mine = {"employee_no": "VH777001", "name": "Mine", "team": "Alpha", "process": "PA"}
    assert client.post(p, json=mine, headers=lec).status_code == 201
    other = {"employee_no": "VH777002", "name": "Other", "team": "Beta", "process": "PA"}
    res = client.post(p, json=other, headers=lec)
    assert res.status_code == 403 and res.json()["code"] == "PERSONNEL_OUT_OF_SCOPE"
    assert client.post(p, json=other, headers=boss).status_code == 201
    # Neither moved out of the department, nor changed or removed when outside it.
    assert client.put(f"{p}/VH777001", json={"team": "Beta"}, headers=lec).status_code == 403
    assert client.put(f"{p}/VH777002", json={"notes": "x"}, headers=lec).status_code == 403
    assert client.delete(f"{p}/VH777002", headers=lec).status_code == 403
    assert client.put(f"{p}/VH777001", json={"notes": "ok"}, headers=lec).status_code == 200
