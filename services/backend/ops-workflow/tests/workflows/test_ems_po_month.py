"""ems-po-month, ems-emergency-po-month and ems-issue-month against a mocked EMS (values invented)."""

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

BASE = "http://ems.pomonth.test"
LIST_URL = f"{BASE}/ems/spare_parts/buy_review/list.do"
DETAIL_URL = f"{BASE}/ems/spare_parts/prv_detail/list.do"
EMERGENCY_URL = f"{BASE}/ems/spare_parts/emergency_po/list.do"
ISSUE_URL = f"{BASE}/ems/spare_parts/issue_history/list.do"
PO_MONTH = Path("workflows/ems-po-month.yml")
EMERGENCY_MONTH = Path("workflows/ems-emergency-po-month.yml")
ISSUE_MONTH = Path("workflows/ems-issue-month.yml")
MONTH = {"date_from": "20260101", "date_to": "20260131"}

LIST_ROWS = [
    {"prvNo": "Q2601-0000001", "equipmentGroup": "EG-1", "partsUseTypeCode": "N001", "tentativeFlag": "N"},
]
DETAIL_ROWS = [
    {"prvNo": "Q2601-0000001", "workOrder": "WO-100000001", "wipEntityId": "51", "poRequestNo": "WOP-1",
     "item": "QTEST0001", "itemDesc": "Belt ** B-1, MAKER-01", "requestQty": "4", "reviewItemQty": "4",
     "poNo": "PA-0001", "poQty": "4", "poPrice": "12.5", "receivingQty": "2", "poCancelFlag": "N",
     "budgetDept": "Team A", "budgetDeptCode": "60001", "requestDate": "20260105101010000"},
    {"prvNo": "Q2601-0000002", "workOrder": "WO-100000002", "item": "QTEST0002", "requestQty": "1"},
    {"prvNo": "", "workOrder": "", "item": "QTEST0003"},
]


def col(body: str, dataset: str, name: str) -> str:
    part = body.split(f'id="{dataset}"')[1].split("</Dataset>")[0]
    found = re.search(rf'<Col id="{name}">([^<]*)</Col>', part)
    return found.group(1) if found else ""


class FakeLogin:
    calls = 0

    def __call__(self) -> tuple[requests.Session, object]:
        self.calls += 1
        session = requests.Session()
        session.cookies.set("JSESSIONID", "po1", domain="ems.pomonth.test", path="/")
        return session, ALICE


@pytest.fixture
def login(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeLogin]:
    monkeypatch.setenv("EMS_BASE_URL", BASE)
    fake = FakeLogin()
    set_ems_session(BASE, SharedEmsSession(BASE, EmsSession(fake), max_concurrent=2))  # type: ignore[arg-type]
    yield fake
    reset_ems_sessions()


def answering(dataset: str, rows: list[dict[str, str]], bodies: list[str]) -> Any:
    def answer(request: httpx.Request) -> httpx.Response:
        bodies.append(request.content.decode("utf-8"))
        xml = serialize_xml(parameters={"errorCode": "1", "errorMsg": ""}, datasets={dataset: rows})
        return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})

    return answer


async def run(workflow_path: Path, inputs: dict[str, Any]) -> tuple[str, Any]:
    wf = load_workflow_from_file(workflow_path)
    assert WorkflowValidator(wf).validate() == []
    connectors = build_connectors(wf)
    try:
        _, status, ctx = await WorkflowScheduler(workflow=wf, connectors=connectors).run(inputs=inputs)
    finally:
        await close_connectors(connectors)
    return status, ctx


@respx.mock
async def test_po_month_sends_the_same_filter_twice_and_joins_by_prv(login: FakeLogin) -> None:
    list_bodies: list[str] = []
    detail_bodies: list[str] = []
    respx.post(LIST_URL).mock(side_effect=answering("ds_list", LIST_ROWS, list_bodies))
    respx.post(DETAIL_URL).mock(side_effect=answering("ds_prvNoInfo", DETAIL_ROWS, detail_bodies))
    status, ctx = await run(PO_MONTH, MONTH)
    assert status == "success", ctx.step_outputs
    for body in (list_bodies[0], detail_bodies[0]):
        assert col(body, "ds_search", "requestFrmDate") == "20260101"
        assert col(body, "ds_search", "requestToDate") == "20260131"
        assert col(body, "ds_search", "dateType") == "REQUEST"
        assert col(body, "ds_search", "type") == "REV_CONFIRM_Q"
    assert col(detail_bodies[0], "ds_search", "excelExportFlag") == "Y"
    lines = ctx.step_outputs["with_list"]
    assert [line["wo_no"] for line in lines] == ["WO-100000001", "WO-100000002"]
    first = lines[0]
    assert (first["prv_no"], first["po_no"], first["po_qty"], first["receiving_qty"]) == (
        "Q2601-0000001", "PA-0001", "4", "2")
    assert (first["budget_dept_code"], first["equipment_group"], first["parts_use_type_code"]) == (
        "60001", "EG-1", "N001")


@respx.mock
async def test_emergency_month_keeps_lines_without_prv(login: FakeLogin) -> None:
    rows = [
        {"wipEntityName": "WO-200000001", "prvNo": "", "poRequestNo": "WOP-9", "item": "QTEST0009",
         "requestQty": "2", "poNo": "PA-0009", "receivingQty": "2", "issueQty": "1", "issueFlag": "N",
         "budgetDept": "Team B", "poCancelFlag": "N"},
        {"wipEntityName": "", "item": "QTEST0010"},
    ]
    bodies: list[str] = []
    respx.post(EMERGENCY_URL).mock(side_effect=answering("ds_result", rows, bodies))
    status, ctx = await run(EMERGENCY_MONTH, MONTH)
    assert status == "success", ctx.step_outputs
    assert col(bodies[0], "ds_search", "requestFrmDate") == "20260101"
    lines = ctx.step_outputs["lines"]
    assert len(lines) == 1
    assert (lines[0]["wo_no"], lines[0]["prv_no"], lines[0]["issue_qty"]) == ("WO-200000001", "", "1")


@respx.mock
async def test_issue_month_maps_price_and_po(login: FakeLogin) -> None:
    rows = [
        {"transactionId": "7001", "partNo": "QTEST0001", "issueQty": "2", "unitPrice": "11.0",
         "poNo": "PA-0001", "wo": "WO-300000001", "woBudgetDeptCode": "60002", "issueDate": "20260110080000000",
         "woDesc": "Line: #101\nReason: PM"},
    ]
    bodies: list[str] = []
    respx.post(ISSUE_URL).mock(side_effect=answering("ds_List", rows, bodies))
    status, ctx = await run(ISSUE_MONTH, MONTH)
    assert status == "success", ctx.step_outputs
    assert col(bodies[0], "ds_Search", "fromValue") == "20260101"
    assert col(bodies[0], "ds_Search", "itemCond") == "N"
    issue = ctx.step_outputs["issues"][0]
    assert (issue["item"], issue["unit_price"], issue["po_no"], issue["wo_no"]) == (
        "QTEST0001", "11.0", "PA-0001", "WO-300000001")


@respx.mock
@pytest.mark.parametrize("workflow", [PO_MONTH, EMERGENCY_MONTH, ISSUE_MONTH])
@pytest.mark.parametrize("dates", [
    {}, {"date_from": "20260101"}, {"date_from": "2026-01-01", "date_to": "20260131"},
    {"date_from": "20260201", "date_to": "20260101"},
])
async def test_month_workflows_never_call_ems_without_a_date_range(
    login: FakeLogin, workflow: Path, dates: dict[str, str]
) -> None:
    routes = [respx.post(url) for url in (LIST_URL, DETAIL_URL, EMERGENCY_URL, ISSUE_URL)]
    status, _ = await run(workflow, dates)
    assert status == "failed"
    assert not any(route.called for route in routes) and login.calls == 0
