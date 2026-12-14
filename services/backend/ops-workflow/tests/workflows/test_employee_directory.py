"""employee-directory-search / employee-directory-sync against a mocked EMS.

The EMS session is faked (logged in as ALICE: userId 600001, organization 20001); the rows
follow the EMS employee popup (values invented).
"""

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

BASE = "http://ems.directory.test"
URL = f"{BASE}/ems/common/popup/retrieve_employee.do"
SEARCH = Path("workflows/employee-directory-search.yml")
SYNC = Path("workflows/employee-directory-sync.yml")

PEOPLE = [
    {"employeeNo": "VH000101", "employeeName": "Tran Thi B", "emailAddress": "tranthib01@example.corp",
     "department": "Maintenance", "departmentCode": "D100", "userId": "600101", "personId": "9101",
     "titleName": "Engineer", "phoneNo": "", "enabledFlag": "C"},
    {"employeeNo": "VH000102", "employeeName": "Le Van C", "emailAddress": "levanc02@example.corp",
     "department": "Maintenance", "departmentCode": "D100", "userId": "600102", "personId": "9102",
     "titleName": "Leader", "phoneNo": "", "enabledFlag": "C"},
    {"employeeNo": "VH000201", "employeeName": "Pham Thi D", "emailAddress": "phamthid03@example.corp",
     "department": "Purchasing", "departmentCode": "D200", "userId": "600201", "personId": "9201",
     "titleName": "Buyer", "phoneNo": "", "enabledFlag": "C"},
]


def col(body: str, name: str) -> str:
    found = re.search(rf'<Col id="{name}">([^<]*)</Col>', body)
    return found.group(1) if found else ""


def param(body: str, name: str) -> str:
    found = re.search(rf'<Parameter id="{name}"[^>]*>([^<]*)</Parameter>', body)
    return found.group(1) if found else ""


class FakeDirectory:
    """common.popup.retrieve_employee: PEOPLE filtered by the ds_Search row; records each request body."""

    def __init__(self) -> None:
        self.bodies: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        body = request.content.decode("utf-8")
        self.bodies.append(body)
        name, dept = col(body, "employeeName").lower(), col(body, "departmentCode")
        rows = [p for p in PEOPLE
                if (not name or name in p["employeeName"].lower())
                and (not dept or dept == p["departmentCode"])]
        xml = serialize_xml(parameters={"errorCode": "1", "errorMsg": ""}, datasets={"ds_List": rows})
        return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})


class FakeLogin:
    def __init__(self) -> None:
        self.calls = 0

    def __call__(self) -> tuple[requests.Session, object]:
        self.calls += 1
        session = requests.Session()
        session.cookies.set("JSESSIONID", "dir1", domain="ems.directory.test", path="/")
        return session, ALICE


@pytest.fixture
def login(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeLogin]:
    monkeypatch.setenv("EMS_BASE_URL", BASE)
    fake = FakeLogin()
    set_ems_session(BASE, SharedEmsSession(BASE, EmsSession(fake), max_concurrent=2))  # type: ignore[arg-type]
    yield fake
    reset_ems_sessions()


async def run(path: Path, inputs: dict[str, Any]) -> tuple[str, Any]:
    wf = load_workflow_from_file(path)
    assert WorkflowValidator(wf).validate() == []
    connectors = build_connectors(wf)
    try:
        _, status, ctx = await WorkflowScheduler(workflow=wf, connectors=connectors).run(inputs=inputs)
    finally:
        await close_connectors(connectors)
    return status, ctx


@respx.mock
async def test_search_sends_the_session_user_and_maps_rows(login: FakeLogin) -> None:
    ems = FakeDirectory()
    respx.post(URL).mock(side_effect=ems)
    status, ctx = await run(SEARCH, {"employee_name": "tran"})
    assert status == "success", ctx.step_outputs

    body = ems.bodies[0]
    assert (param(body, "_ems_userId"), param(body, "_ems_organizationId")) == ("600001", "20001")
    assert col(body, "organizationId") == "20001" and col(body, "enabledFlag") == "Y"
    assert col(body, "employeeName") == "tran"
    assert "@session" not in body

    assert ctx.step_outputs["employees"] == [{
        "employee_no": "VH000101", "name": "Tran Thi B", "email": "tranthib01@example.corp",
        "phone": "", "title": "Engineer", "department": "Maintenance", "department_code": "D100",
        "ems_user_id": "600101", "ems_person_id": "9101", "enabled_flag": "C",
    }]
    assert login.calls == 1


@pytest.mark.parametrize("inputs", [{}, {"employee_name": "ab"}, {"department": "%% "}])
@respx.mock
async def test_search_without_a_real_criterion_never_calls_ems(
    login: FakeLogin, inputs: dict[str, str]
) -> None:
    route = respx.post(URL)
    status, ctx = await run(SEARCH, inputs)
    assert status == "failed"
    assert route.called is False and login.calls == 0


@respx.mock
async def test_sync_searches_each_department_once(login: FakeLogin) -> None:
    ems = FakeDirectory()
    respx.post(URL).mock(side_effect=ems)
    status, ctx = await run(SYNC, {"department_codes": ["D100", "D200"]})
    assert status == "success", ctx.step_outputs
    assert [col(b, "departmentCode") for b in ems.bodies] == ["D100", "D200"]
    assert sorted(r["employee_no"] for r in ctx.step_outputs["employees"]) == [
        "VH000101", "VH000102", "VH000201"]
    assert login.calls == 1


@respx.mock
async def test_sync_without_departments_sends_nothing(login: FakeLogin) -> None:
    route = respx.post(URL)
    status, ctx = await run(SYNC, {})
    assert status == "success"
    assert ctx.step_outputs["employees"] == []
    assert route.called is False and login.calls == 0
