"""Organisation pasted from EMS (org_import, docs/plans/org-structure-plan.md).

EMS is reached through ops-workflow's department-directory-search, faked with an httpx
MockTransport that searches a small fictional department list by part of a name.
"""

from __future__ import annotations

import asyncio
import json
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from procurement_api.db import create_engine
from procurement_api.directory import OpsflowDirectory
from tests.test_master_data_api import client, items, login, save  # noqa: F401  (client: fixture)

URL = "/api/v1/master/org/import"

# Fictional EMS department list: (code, name, budget code, budget name).
EMS = [
    ("71000", "Division Alpha", "71000", "Division Alpha"),
    ("71100", "Alpha Tech Team", "71100", "Alpha Tech Team"),
    ("71110", "Alpha Part A", "71100", "Alpha Tech Team"),
    # Unit -> part: its budget department is its part.
    ("71111", "Alpha Unit A1", "71110", "Alpha Part A"),
    # Unit -> team: its budget department is its team.
    ("71112", "Alpha Unit A2", "71100", "Alpha Tech Team"),
    # Its budget department is neither its part nor its team.
    ("71113", "Alpha Unit A3", "79000", "Other Budget Team"),
    ("71119", "Alpha Unit A1 Old", "71110", "Alpha Part A"),
    ("71200", "Twin Unit", "71110", "Alpha Part A"),
    ("71201", "Twin Unit", "71110", "Alpha Part A"),
    ("73000", "Purchase Support Team", "73000", "Purchase Support Team"),
]


def row(department: str = "", team: str = "", part: str = "", unit: str = "", process: str = "",
        budget_team: str = "") -> dict[str, str]:
    return {"department": department, "team": team, "part": part, "unit": unit, "process": process,
            "budget_team": budget_team}


ALPHA = ("Division Alpha", "Alpha Tech Team", "Alpha Part A")
GOOD = [
    row(*ALPHA, "Alpha Unit A1", "db", "Alpha Tech Team"),
    row(*ALPHA, "Alpha Unit A1", "BD", "Alpha Tech Team"),
    row(*ALPHA, "Alpha Unit A2", "DB", "Alpha Tech Team"),
    row("Division Gone", "Purchase Support Team"),
]


@pytest.fixture
def searched(client: TestClient) -> list[str]:  # noqa: F811
    """Names the import searched EMS for, in order."""
    names: list[str] = []
    runs: dict[str, str] = {}

    def engine(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/api/v1/workflows/department-directory-search/runs":
            name = json.loads(request.content)["inputs"]["department"]
            names.append(name)
            run_id = f"r{len(names)}"
            runs[run_id] = name
            return httpx.Response(200, json={"run_id": run_id, "status": "success"})
        if path.startswith("/api/v1/runs/") and path.endswith("/result"):
            name = runs[path.split("/")[4]].lower()
            found = [{"department_code": c, "name": n, "budget_code": bc, "budget_name": bn}
                     for c, n, bc, bn in EMS if name in n.lower()]
            return httpx.Response(200, json={"ems_departments": found})
        return httpx.Response(404)

    client.app.state.directory = OpsflowDirectory(  # type: ignore[attr-defined]
        "http://engine.test", "k", transport=httpx.MockTransport(engine))
    return names


def post(c: TestClient, h: dict[str, str], rows: list[dict[str, str]], *, dry_run: bool = True,
         status: int = 200) -> dict[str, Any]:
    res = c.post(URL, params={"dry_run": str(dry_run).lower()}, json={"rows": rows}, headers=h)
    assert res.status_code == status, res.text
    body: dict[str, Any] = res.json()
    return body


def issues(body: dict[str, Any], what: str = "errors") -> set[tuple[int, str, str | None]]:
    return {(r["row"], i["code"], i["field"]) for r in body["rows"] for i in r[what]}


def sql(database_url: str, statement: str) -> list[tuple[Any, ...]]:
    async def run() -> list[tuple[Any, ...]]:
        engine = create_engine(database_url)
        try:
            async with engine.begin() as conn:
                res = await conn.execute(text(statement))
                return [tuple(r) for r in res] if res.returns_rows else []
        finally:
            await engine.dispose()

    return asyncio.run(run())


def test_preview_tree_warnings_and_one_search_per_name(client: TestClient, searched: list[str]) -> None:  # noqa: F811
    boss = login(client, "boss01")
    body = post(client, boss, GOOD)
    assert body["dry_run"] is True and body["applied"] is False
    # Each distinct name once (Alpha Tech Team is both a team and a Budget Team).
    assert searched == ["Division Alpha", "Alpha Tech Team", "Alpha Part A", "Alpha Unit A1", "Alpha Unit A2",
                        "Division Gone", "Purchase Support Team"]
    assert issues(body) == set()
    # Department not in EMS: skipped, the team kept without one. Unit A1's EMS budget is its part.
    assert issues(body, "warnings") == {(1, "BUDGET_DIFFERS", "budget_team"), (2, "BUDGET_DIFFERS", "budget_team"),
                                        (4, "DEPARTMENT_SKIPPED", "department")}
    [dept] = body["departments"]
    [team] = dept["teams"]
    [part] = team["parts"]
    assert (dept["code"], team["code"], team["id"], part["code"]) == ("71000", "71100", "71100", "71110")
    a1, a2 = part["units"]
    assert (a1["code"], a1["processes"], a1["ems_parent"]) == ("71111", ["DB", "BD"], "71110")
    assert (a2["code"], a2["processes"], a2["ems_parent"]) == ("71112", ["DB"], "71100")
    # A unit stores the pasted Budget Team; EMS's is kept beside it for the warning.
    assert (a1["budget_code"], a1["budget_name"], a1["ems_budget_code"]) == ("71100", "Alpha Tech Team", "71110")
    assert (team["budget_code"], team["budget_name"]) == ("71100", "Alpha Tech Team")
    # Support team: Department and Team only.
    [support] = body["teams_without_department"]
    assert (support["code"], support["parts"]) == ("73000", [])
    assert body["counts"] == {"added": 8, "changed": 0, "removed": 0}
    assert body["changes"]["processes"]["added"] == ["DB", "BD"]
    assert items(client, boss, "teams") == []  # a dry run stores nothing


def test_row_errors_and_exact_names(client: TestClient, searched: list[str]) -> None:  # noqa: F811
    boss = login(client, "boss01")
    rows = [
        row("Division Alpha", "alpha tech team"),  # case counts
        row("Division Alpha", "Alpha  Tech Team"),  # so do inner spaces
        row("", "Alpha Tech Team", "", "Alpha Unit A1"),
        row(*ALPHA, "Twin Unit", "DB"),
        row("Division Alpha", "", "Alpha Part A"),
        row(*ALPHA, "", "DB"),
        row(*ALPHA, "Alpha Unit A3", "DB", "Alpha Tech Team"),
        row(" Division Alpha ", " Alpha Tech Team ", " Alpha Part A ", " Alpha Unit A1 Old "),  # outer spaces dropped
        row(),  # empty rows are skipped
    ]
    body = post(client, boss, rows)
    assert issues(body) == {(1, "NOT_IN_EMS", "team"), (2, "NOT_IN_EMS", "team"),
                            (3, "UNIT_WITHOUT_PART", "part"), (4, "AMBIGUOUS", "unit"),
                            (5, "TEAM_REQUIRED", "team"), (6, "PROCESS_WITHOUT_UNIT", "unit")}
    assert (7, "EMS_PARENT_DIFFERS", "unit") in issues(body, "warnings")
    assert [r["row"] for r in body["rows"]] == list(range(1, 9))
    units = body["departments"][0]["teams"][0]["parts"][0]["units"]
    assert [u["code"] for u in units] == ["71113", "71119"]
    # Not stored while any row has an error.
    res = post(client, boss, rows, dry_run=False, status=422)
    assert res["code"] == "ORG_IMPORT_INVALID" and len(res["rows"]) == 6
    assert items(client, boss, "units") == []


def test_replace_is_blocked_while_used_then_replaces_everything(
    client: TestClient, searched: list[str], migrated: str,  # noqa: F811
) -> None:
    boss = login(client, "boss01")
    save(client, boss, "departments", [{"code": "OLD", "name": "Old Department"}])
    save(client, boss, "teams", [{"code": "AT", "name": "Alpha Tech Team", "dept_code": "OLD", "location": "F2"},
                                 {"code": "OT", "name": "Old Team", "dept_code": "OLD"}])
    res = client.put("/api/v1/master/teams/AT/budget", json={"budget_code": "70000", "budget_name": "Set by ADMIN"},
                     headers=boss)
    assert res.status_code == 200, res.text
    for person in ({"employee_no": "VH100001", "name": "Old team person", "team": "Old Team"},
                   {"employee_no": "VH100002", "name": "Engineer", "team": "Alpha Tech Team",
                    "processes": ["ZZ"]}):
        assert client.post("/api/v1/personnel", json=person, headers=boss).status_code == 201
    save(client, boss, "parts", [{"code": "71110", "name": "Part A short", "team": "AT"}])
    sql(migrated, "UPDATE personnel SET part = '71110' WHERE employee_no = 'VH100002'")

    body = post(client, boss, GOOD, dry_run=False, status=409)
    assert body["code"] == "ORG_IMPORT_IN_USE"
    assert {(u["kind"], u["key"]) for u in body["in_use"]} == {("teams", "OT"), ("parts", "71110")}
    assert "1 people" in next(u for u in body["in_use"] if u["key"] == "OT")["used_by"]
    assert [t["id"] for t in items(client, boss, "teams")] == ["AT", "OT"]  # nothing changed

    preview = post(client, boss, GOOD)
    assert preview["changes"]["teams"] == {"added": ["73000"], "changed": ["AT"], "removed": ["OT"]}
    assert preview["changes"]["departments"]["removed"] == ["OLD"]

    assert client.delete("/api/v1/personnel/VH100001", headers=boss).status_code == 204
    sql(migrated, "UPDATE personnel SET processes = '[\"BD\"]' WHERE employee_no = 'VH100002'")
    body = post(client, boss, GOOD, dry_run=False)
    assert body["applied"] is True

    assert [d["code"] for d in items(client, boss, "departments")] == ["71000"]
    teams = {t["id"]: t for t in items(client, boss, "teams")}
    assert set(teams) == {"AT", "73000"}
    # The kept team keeps its id, name, location and the Budget Team an ADMIN set.
    at = teams["AT"]
    assert (at["code"], at["dept_code"], at["location"], at["processes"]) == ("71100", "71000", "F2", ["DB", "BD"])
    assert (at["budget_code"], at["budget_name"], at["ems_budget_code"]) == ("70000", "Set by ADMIN", "71100")
    assert teams["73000"]["dept_code"] == ""
    [part] = items(client, boss, "parts")
    assert (part["name"], part["team"], part["processes"]) == ("Part A short", "AT", ["DB", "BD"])
    units = {u["code"]: u for u in items(client, boss, "units")}
    assert {c: u["processes"] for c, u in units.items()} == {"71111": ["DB", "BD"], "71112": ["DB"]}
    assert units["71111"]["name"] == "Alpha Unit A1"
    procs = {p["code"]: p["name"] for p in items(client, boss, "processes")}
    assert procs == {"DB": "DB", "BD": "BD"}

    # The same paste again changes nothing.
    assert post(client, boss, GOOD)["counts"] == {"added": 0, "changed": 0, "removed": 0}


def test_import_is_for_lec_and_super_admins_only(client: TestClient, searched: list[str]) -> None:  # noqa: F811
    boss = login(client, "boss01")
    for name, role in (("lec01", "APPROVER"), ("adm01", "ADMIN")):
        assert client.put(f"/api/v1/users/{name}/role", json={"role": role}, headers=boss).status_code == 200
    # ADMIN and VIEWER (alice01 has no role) may not, not even the dry run.
    for name in ("adm01", "alice01"):
        res = client.post(URL, json={"rows": GOOD}, headers=login(client, name))
        assert res.status_code == 403 and res.json()["code"] == "PERMISSION_DENIED"
    assert searched == []
    # LEC and a super admin may.
    for name in ("lec01", "boss01"):
        assert post(client, login(client, name), GOOD)["dry_run"] is True


def test_em_nos_of_a_team_missing_from_the_paste_block_the_import(
    client: TestClient, searched: list[str],  # noqa: F811
) -> None:
    boss = login(client, "boss01")
    save(client, boss, "processes", [{"code": "PA", "name": "Process A"}])
    save(client, boss, "lines", [{"id": "#201", "processes": ["PA"]}])
    save(client, boss, "teams", [{"code": "OT", "name": "Old Team"}])
    save(client, boss, "em-nos", [{"em_no": "HWBMTL21EC0101", "process": "PA", "team": "OT"}])

    body = post(client, boss, GOOD, dry_run=False, status=409)
    assert body["code"] == "ORG_IMPORT_IN_USE"
    [used] = body["in_use"]
    assert (used["kind"], used["key"], used["used_by"]) == ("teams", "OT", ["1 EM No"])
    assert [t["id"] for t in items(client, boss, "teams")] == ["OT"]  # nothing changed
