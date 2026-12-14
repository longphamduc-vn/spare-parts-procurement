"""item-catalog-lookup against a mocked EMS (values invented)."""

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

BASE = "http://ems.items.test"
URL = f"{BASE}/ems/spare_parts/stock_status/search.do"
LOOKUP = Path("workflows/item-catalog-lookup.yml")

ROWS = [
    {"itemName": "QTEST0001", "organizationId": "20001", "inventoryItemId": "9001",
     "itemDescription": "Hose ** H-6", "catalogGroupName": "Q4.Hose/Tube", "maker": "ACME",
     "model": "H-6", "onhandQuantity": "3"},
    {"itemName": "QTEST0002", "organizationId": "20001", "inventoryItemId": "9002",
     "itemDescription": "Valve ** V-1", "catalogGroupName": "Q4.Solenoid Valve", "maker": "ACME",
     "model": "V-1", "onhandQuantity": "0"},
]


class FakeLogin:
    calls = 0

    def __call__(self) -> tuple[requests.Session, object]:
        self.calls += 1
        session = requests.Session()
        session.cookies.set("JSESSIONID", "item1", domain="ems.items.test", path="/")
        return session, ALICE


@pytest.fixture
def login(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeLogin]:
    monkeypatch.setenv("EMS_BASE_URL", BASE)
    fake = FakeLogin()
    set_ems_session(BASE, SharedEmsSession(BASE, EmsSession(fake), max_concurrent=2))  # type: ignore[arg-type]
    yield fake
    reset_ems_sessions()


async def run(inputs: dict[str, Any]) -> tuple[str, Any]:
    wf = load_workflow_from_file(LOOKUP)
    assert WorkflowValidator(wf).validate() == []
    connectors = build_connectors(wf)
    try:
        _, status, ctx = await WorkflowScheduler(workflow=wf, connectors=connectors).run(inputs=inputs)
    finally:
        await close_connectors(connectors)
    return status, ctx


@respx.mock
async def test_one_call_for_all_codes(login: FakeLogin) -> None:
    bodies: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        bodies.append(request.content.decode("utf-8"))
        xml = serialize_xml(parameters={"errorCode": "1", "errorMsg": ""}, datasets={"ds_result": ROWS})
        return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})

    respx.post(URL).mock(side_effect=answer)
    status, ctx = await run({"item_codes": ["QTEST0001", "QTEST0002", "QNONE0000"]})
    assert status == "success", ctx.step_outputs
    assert len(bodies) == 1
    item_info = bodies[0].split('id="ds_ItemInfo"')[1]
    assert re.findall(r'<Col id="item">([^<]*)</Col>', item_info) == ["QTEST0001", "QTEST0002", "QNONE0000"]
    first = ctx.step_outputs["items"][0]
    master = ["item", "item_desc", "catalog_group", "maker", "model", "inventory_item_id"]
    assert {k: first[k] for k in master} == {
        "item": "QTEST0001", "item_desc": "Hose ** H-6", "catalog_group": "Q4.Hose/Tube",
        "maker": "ACME", "model": "H-6", "inventory_item_id": "9001",
    }
    # Reference stock comes with it; a column EMS did not send is None.
    assert first["stock_onhand_qty"] == "3"
    assert first["fdm_url"] is None
    assert len(ctx.step_outputs["items"]) == 2


@respx.mock
async def test_needs_codes(login: FakeLogin) -> None:
    route = respx.post(URL)
    status, _ = await run({"item_codes": []})
    assert status == "failed"
    assert route.called is False and login.calls == 0
