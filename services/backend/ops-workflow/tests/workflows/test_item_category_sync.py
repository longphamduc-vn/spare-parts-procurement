"""item-category-list and item-category-items against a mocked EMS (values invented)."""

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

BASE = "http://ems.categories.test"
CATEGORY_URL = f"{BASE}/ems/common/popup/retrieve_category_code.do"
STOCK_URL = f"{BASE}/ems/spare_parts/stock_status/search.do"
CATEGORY_LIST = Path("workflows/item-category-list.yml")
CATEGORY_ITEMS = Path("workflows/item-category-items.yml")

CATEGORY_ROWS = [
    {"uniqueNo": "001", "code": "QTEST01", "description": "Q4.Test Coolant",
     "catalogGroupId": "423", "chkFlag": ""},
    {"uniqueNo": "002", "code": "QTEST02", "description": "Q4.Test Belt",
     "catalogGroupId": "464", "chkFlag": ""},
    {"uniqueNo": "003", "code": "", "description": "Missing code",
     "catalogGroupId": "999", "chkFlag": ""},
]

ITEM_ROWS = [
    {"itemName": "QITEM0001", "organizationId": "20001", "inventoryItemId": "9101",
     "itemDescription": "Belt ** B-1", "catalogGroupName": "Q4.Test Belt", "maker": "ACME",
     "model": "B-1", "onhandQuantity": "5"},
    {"itemName": "QITEM0001", "organizationId": "20001", "inventoryItemId": "9101",
     "itemDescription": "Belt ** B-1", "catalogGroupName": "Q4.Test Belt", "maker": "ACME",
     "model": "B-1", "onhandQuantity": "5"},
    {"itemName": "QITEM0002", "organizationId": "20001", "inventoryItemId": "9102",
     "itemDescription": "Belt ** B-2", "catalogGroupName": "Q4.Test Belt", "maker": "ACME",
     "model": "B-2", "onhandQuantity": "0"},
]


def col(body: str, name: str) -> str:
    found = re.search(rf'<Col id="{name}">([^<]*)</Col>', body)
    return found.group(1) if found else ""


class FakeLogin:
    calls = 0

    def __call__(self) -> tuple[requests.Session, object]:
        self.calls += 1
        session = requests.Session()
        session.cookies.set("JSESSIONID", "cat1", domain="ems.categories.test", path="/")
        return session, ALICE


@pytest.fixture
def login(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeLogin]:
    monkeypatch.setenv("EMS_BASE_URL", BASE)
    fake = FakeLogin()
    set_ems_session(BASE, SharedEmsSession(BASE, EmsSession(fake), max_concurrent=2))  # type: ignore[arg-type]
    yield fake
    reset_ems_sessions()


async def run(workflow_path: Path, inputs: dict[str, Any] | None = None) -> tuple[str, Any]:
    wf = load_workflow_from_file(workflow_path)
    assert WorkflowValidator(wf).validate() == []
    connectors = build_connectors(wf)
    try:
        _, status, ctx = await WorkflowScheduler(workflow=wf, connectors=connectors).run(
            inputs=inputs or {}
        )
    finally:
        await close_connectors(connectors)
    return status, ctx


@respx.mock
async def test_category_list_fetches_and_maps_rows(login: FakeLogin) -> None:
    bodies: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        bodies.append(request.content.decode("utf-8"))
        xml = serialize_xml(
            parameters={"errorCode": "1", "errorMsg": ""},
            datasets={"ds_List": CATEGORY_ROWS},
        )
        return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})

    respx.post(CATEGORY_URL).mock(side_effect=answer)
    status, ctx = await run(CATEGORY_LIST)
    assert status == "success", ctx.step_outputs
    assert len(bodies) == 1
    assert "<Dataset" not in bodies[0]
    assert 'id="_ems_organizationId"' in bodies[0]
    assert ctx.step_outputs["categories"] == [
        {"code": "QTEST01", "description": "Q4.Test Coolant",
         "catalog_group_id": "423", "unique_no": "001"},
        {"code": "QTEST02", "description": "Q4.Test Belt",
         "catalog_group_id": "464", "unique_no": "002"},
    ]


@respx.mock
async def test_category_items_sends_category_and_maps_six_columns(login: FakeLogin) -> None:
    bodies: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        bodies.append(request.content.decode("utf-8"))
        xml = serialize_xml(
            parameters={"errorCode": "1", "errorMsg": ""},
            datasets={"ds_result": ITEM_ROWS},
        )
        return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})

    respx.post(STOCK_URL).mock(side_effect=answer)
    status, ctx = await run(CATEGORY_ITEMS, {"category_code": "QTEST02"})
    assert status == "success", ctx.step_outputs
    assert len(bodies) == 1
    ds_search = bodies[0].split('id="ds_search"')[1].split("</Dataset>")[0]
    assert col(ds_search, "itemCategory") == "QTEST02"
    assert col(ds_search, "organizationId") == "20001"
    assert col(ds_search, "itemCond") == "Y"
    assert col(ds_search, "optimizeFlag") == "Y"
    assert col(ds_search, "optimizedApplyDate") == "20210316"
    ds_item_info = bodies[0].split('id="ds_ItemInfo"')[1].split("</Dataset>")[0]
    for col_name in ("item", "itemDesc", "inventoryItemId", "remark"):
        assert f'id="{col_name}"' in ds_item_info
    assert "<Row>" not in ds_item_info
    assert ctx.step_outputs["items"] == [
        {"item": "QITEM0001", "item_desc": "Belt ** B-1", "catalog_group": "Q4.Test Belt",
         "maker": "ACME", "model": "B-1", "inventory_item_id": "9101"},
        {"item": "QITEM0002", "item_desc": "Belt ** B-2", "catalog_group": "Q4.Test Belt",
         "maker": "ACME", "model": "B-2", "inventory_item_id": "9102"},
    ]


@respx.mock
@pytest.mark.parametrize("code", ["", "   ", "QBA"])
async def test_category_items_requires_four_chars(login: FakeLogin, code: str) -> None:
    route = respx.post(STOCK_URL)
    status, _ = await run(CATEGORY_ITEMS, {"category_code": code})
    assert status == "failed"
    assert route.called is False and login.calls == 0


STOCK_SEARCH = Path("workflows/item-stock-search.yml")


@respx.mock
async def test_stock_search_by_category_and_model(login: FakeLogin) -> None:
    bodies: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        bodies.append(request.content.decode("utf-8"))
        xml = serialize_xml(
            parameters={"errorCode": "1", "errorMsg": ""},
            datasets={"ds_result": ITEM_ROWS[:1]},
        )
        return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})

    respx.post(STOCK_URL).mock(side_effect=answer)

    status, ctx = await run(
        STOCK_SEARCH,
        {"category_code": "QCAC1306", "category_desc": "Q4.Diaphragm", "stock_flag": "Y"},
    )
    assert status == "success", ctx.step_outputs
    ds_search = bodies[0].split('id="ds_search"')[1].split("</Dataset>")[0]
    assert col(ds_search, "itemCond") == "N"
    assert col(ds_search, "itemCategory") == "QCAC1306"
    assert col(ds_search, "itemCategoryDesc") == "Q4.Diaphragm"
    assert col(ds_search, "stockFlag") == "Y"
    assert col(ds_search, "optimizeFlag") == "Y"
    assert col(ds_search, "optimizedApplyDate") == "20210316"
    assert ctx.step_outputs["items"][0]["item"] == "QITEM0001"
    assert ctx.step_outputs["items"][0]["stock_onhand_qty"] == "5"

    status2, _ = await run(STOCK_SEARCH, {"model": "DDP-222414"})
    assert status2 == "success"
    ds_search2 = bodies[1].split('id="ds_search"')[1].split("</Dataset>")[0]
    assert col(ds_search2, "itemCond") == "N"
    assert col(ds_search2, "model") == "DDP-222414"
    assert col(ds_search2, "itemCategory") == ""
    assert col(ds_search2, "stockFlag") == ""


@respx.mock
async def test_stock_search_requires_criteria(login: FakeLogin) -> None:
    route = respx.post(STOCK_URL)
    status, _ = await run(STOCK_SEARCH, {"category_code": "", "model": "a"})
    assert status == "failed"
    assert route.called is False and login.calls == 0
