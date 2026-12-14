"""department-directory-search against a mocked EMS (values invented)."""

import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest
import requests
import respx
from ems_auth import EmsSession
from ems_auth.testing import ALICE

from opsflow.connectors.nexacro.codec_xml import serialize_xml
from opsflow.connectors.nexacro.ems_session import (
    SharedEmsSession,
    reset_ems_sessions,
    set_ems_session,
)
from opsflow.core.parser import load_workflow_from_file
from opsflow.core.scheduler import WorkflowScheduler, build_connectors, close_connectors
from opsflow.core.validator import WorkflowValidator

BASE = "http://ems.departments.test"
URL = f"{BASE}/ems/common/popup/retrieve_owing_department.do"
SEARCH = Path("workflows/department-directory-search.yml")

DEPARTMENTS = [
    {"organizationId": "20001", "departmentId": "5001", "departmentCode": "70001",
     "description": "ACME Tech Alpha Part", "enabledFlag": "Y", "hrDeptEnableFlag": "Y",
     "budgetDeptCode": "70001", "budgetDeptDesc": "ORG.ACME Tech Alpha Part", "chkFlag": ""},
    {"organizationId": "20001", "departmentId": "5002", "departmentCode": "70002",
     "description": "ACME Tech Alpha Unit A1", "enabledFlag": "Y", "hrDeptEnableFlag": "N",
     "budgetDeptCode": "70001", "budgetDeptDesc": "ORG.ACME Tech Alpha Part", "chkFlag": ""},
]


def col(body: str, name: str) -> str:
    found = re.search(rf'<Col id="{name}">([^<]*)</Col>', body)
    return found.group(1) if found else ""


class FakeLogin:
    calls = 0

    def __call__(self) -> tuple[requests.Session, object]:
        self.calls += 1
        session = requests.Session()
        session.cookies.set("JSESSIONID", "dep1", domain="ems.departments.test", path="/")
        return session, ALICE


@pytest.fixture
def login(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeLogin]:
    monkeypatch.setenv("EMS_BASE_URL", BASE)
    fake = FakeLogin()
    set_ems_session(BASE, SharedEmsSession(BASE, EmsSession(fake), max_concurrent=2))  # type: ignore[arg-type]
    yield fake
    reset_ems_sessions()


async def run(inputs: dict[str, Any]) -> tuple[str, Any]:
    wf = load_workflow_from_file(SEARCH)
    assert WorkflowValidator(wf).validate() == []
    connectors = build_connectors(wf)
    try:
        _, status, ctx = await WorkflowScheduler(workflow=wf, connectors=connectors).run(inputs=inputs)
    finally:
        await close_connectors(connectors)
    return status, ctx


@respx.mock
async def test_search_maps_parts_and_units(login: FakeLogin) -> None:
    bodies: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        bodies.append(request.content.decode("utf-8"))
        xml = serialize_xml(parameters={"errorCode": "1", "errorMsg": ""}, datasets={"ds_List": DEPARTMENTS})
        return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})

    respx.post(URL).mock(side_effect=answer)
    status, ctx = await run({"department": "ACME Tech"})
    assert status == "success", ctx.step_outputs
    assert col(bodies[0], "owningDepartmentDesc") == "ACME Tech"
    assert col(bodies[0], "organizationId") == "20001"
    assert ctx.step_outputs["departments"][1] == {
        "department_code": "70002", "department_id": "5002", "name": "ACME Tech Alpha Unit A1",
        "budget_code": "70001", "budget_name": "ORG.ACME Tech Alpha Part",
        "enabled_flag": "Y", "hr_enabled_flag": "N",
    }


@respx.mock
async def test_search_by_department_code(login: FakeLogin) -> None:
    bodies: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        bodies.append(request.content.decode("utf-8"))
        xml = serialize_xml(parameters={"errorCode": "1", "errorMsg": ""}, datasets={"ds_List": DEPARTMENTS[:1]})
        return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})

    respx.post(URL).mock(side_effect=answer)
    status, ctx = await run({"department_code": "70001"})
    assert status == "success", ctx.step_outputs
    assert col(bodies[0], "owningDepartment") == "70001"
    assert col(bodies[0], "owningDepartmentDesc") == ""
    assert ctx.step_outputs["departments"][0]["department_code"] == "70001"


@respx.mock
async def test_search_needs_three_characters(login: FakeLogin) -> None:
    route = respx.post(URL)
    status, _ = await run({"department": "ab"})
    assert status == "failed"
    status2, _ = await run({"department_code": "12"})
    assert status2 == "failed"
    assert route.called is False and login.calls == 0


@respx.mock
async def test_loads_the_budget_department_of_a_unit(login: FakeLogin) -> None:
    """A unit found without its part: the part (budget department) is loaded by code."""
    part, unit = DEPARTMENTS
    searched: list[tuple[str, str]] = []

    def answer(request: httpx.Request) -> httpx.Response:
        body = request.content.decode("utf-8")
        code, desc = col(body, "owningDepartment"), col(body, "owningDepartmentDesc")
        searched.append((code, desc))
        rows = [part] if code == "70001" else [unit]
        xml = serialize_xml(parameters={"errorCode": "1", "errorMsg": ""}, datasets={"ds_List": rows})
        return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})

    respx.post(URL).mock(side_effect=answer)
    status, ctx = await run({"department": "Unit A1"})
    assert status == "success", ctx.step_outputs
    assert searched == [("", "Unit A1"), ("70001", "")]
    assert [d["department_code"] for d in ctx.step_outputs["departments"]] == ["70002", "70001"]


@respx.mock
async def test_a_part_found_with_its_units_is_listed_once(login: FakeLogin) -> None:
    def answer(request: httpx.Request) -> httpx.Response:
        xml = serialize_xml(parameters={"errorCode": "1", "errorMsg": ""}, datasets={"ds_List": DEPARTMENTS})
        return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})

    respx.post(URL).mock(side_effect=answer)
    status, ctx = await run({"department": "ACME Tech"})
    assert status == "success", ctx.step_outputs
    assert [d["department_code"] for d in ctx.step_outputs["departments"]] == ["70001", "70002"]


# The real EMS response (docs/api-catalog): Unit B1 of the PE/PF Part.
SAMPLE = (Path(__file__).resolve().parents[5] / "docs" / "api-catalog" / "04-master-data-and-lookups"
          / "samples" / "common.popup.retrieve_owing_department.response.xml")


@respx.mock
async def test_the_captured_ems_sample_loads_its_budget_department(login: FakeLogin) -> None:
    part = {"organizationId": "20001", "departmentId": "3741692", "departmentCode": "62729",
            "description": "SITE-A Assy Technology PE/PF Part", "enabledFlag": "Y",
            "hrDeptEnableFlag": "Y", "budgetDeptCode": "62729",
            "budgetDeptDesc": "ORG.SITE-A Assy Technology PE/PF Part", "chkFlag": ""}
    searched: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        code = col(request.content.decode("utf-8"), "owningDepartment")
        searched.append(code)
        if code == "62729":
            xml = serialize_xml(parameters={"errorCode": "1", "errorMsg": ""}, datasets={"ds_List": [part]})
        else:
            xml = SAMPLE.read_text(encoding="utf-8")
        return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})

    respx.post(URL).mock(side_effect=answer)
    status, ctx = await run({"department": "PE/PF Unit B1"})
    assert status == "success", ctx.step_outputs
    assert searched == ["", "62729"]
    assert ctx.step_outputs["departments"] == [
        {"department_code": "62014", "department_id": "3788653",
         "name": "SITE-A Assy Technology PE/PF Unit B1", "budget_code": "62729",
         "budget_name": "ORG.SITE-A Assy Technology PE/PF Part",
         "enabled_flag": "Y", "hr_enabled_flag": "Y"},
        {"department_code": "62729", "department_id": "3741692",
         "name": "SITE-A Assy Technology PE/PF Part", "budget_code": "62729",
         "budget_name": "ORG.SITE-A Assy Technology PE/PF Part",
         "enabled_flag": "Y", "hr_enabled_flag": "Y"},
    ]
