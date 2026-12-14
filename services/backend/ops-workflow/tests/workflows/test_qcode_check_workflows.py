"""Tests for item-po-price.yml (price-by-site), item-target.yml (target-stock detail) and qcode-check.yml.

Response rows are cut from real EMS captures (2026-12-08): QDAE70594 (UP001, priced),
QCAD20056 (Stop PO "Stop Production" with a replacement model), QCAK72273 (re-activated).
"""

from __future__ import annotations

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

BASE = "http://ems.qcode.test"
STOCK_URL = f"{BASE}/ems/spare_parts/stock_status/search.do"
INTERLOCKS_URL = f"{BASE}/ems/purchasing/item_po_status/list.do"
PRICE_URL = f"{BASE}/ems/spare_parts/po_price_by_site/list.do"
TARGET_URL = f"{BASE}/ems/stock_management/target_stock/detail_search.do"
DETAIL_URL = f"{BASE}/ems/spare_parts/item_detail/retrieve.do"

WORKFLOWS_DIR = Path(__file__).resolve().parents[2] / "workflows"

STOCK_ROWS = [
    {"itemName": "QDAE70594", "inventoryItemId": "3468281", "itemDescription": "LED Lamp ** LV-ICFV-040-H29-SW",
     "itemStatus": "Active", "uomCode": "EA", "maker": "MAKER-38", "catalogGroupName": "Q4.LED Lamp",
     "model": "LV-ICFV-040-H29-SW", "itemTypeName": "Total Management", "onhandQuantity": "0",
     "allocatedQuantity": "0", "availableQuantity": "0", "unitPriceNew": "536.065", "unitPriceReb": "0",
     "unitPriceUnl": "0", "fdmUrl": "http://fdm/drawing/qcode?oid=241373772", "redFlag": "N",
     "availableTransferQtyAll": "0", "repairRequestQty": "0", "waitRepairQty": "0"},
    {"itemName": "QCAD20056", "inventoryItemId": "2863114", "itemDescription": "Pneumatic Cylinder ** CDQ2YA32-30DCM",
     "itemStatus": "StopPO", "uomCode": "EA", "maker": "MAKER-03", "catalogGroupName": "Q4.Pneumatic Cylinder",
     "model": "CDQ2YA32-30DCM", "itemTypeName": "Invidual Management", "onhandQuantity": "0",
     "allocatedQuantity": "0", "availableQuantity": "0", "unitPriceNew": "0", "unitPriceReb": "0",
     "unitPriceUnl": "0", "fdmUrl": "http://fdm/drawing/qcode?oid=108971727", "redFlag": "Y",
     "availableTransferQtyAll": "0", "repairRequestQty": "0", "waitRepairQty": "0"},
]

# Real ds_Rtn: no inventoryItemId column, rows not in invItemList order.
INTERLOCK_ROWS = [
    {"item": "QCAD20056", "disuseInventoryFlag": "N", "inventoryItemStatusCode": "StopPO",
     "agingInterlockFlag": "N", "unitPriceStatusCode": "UP005", "buyerId": "7000002", "unitPriceFlag": "Y",
     "stopPoFlag": "Y", "transferQty": "0", "transferFlag": "N", "applyFlag": "N", "waitRepairQty": "0",
     "waitRepairFlag": "N", "poOptTargetFlag": "N", "qltyMgtTargetFlag": "N"},
    {"item": "QDAE70594", "disuseInventoryFlag": "N", "inventoryItemStatusCode": "Active",
     "agingInterlockFlag": "N", "unitPriceStatusCode": "UP001", "buyerId": "877778", "unitPriceFlag": "N",
     "stopPoFlag": "N", "transferQty": "0", "transferFlag": "N", "applyFlag": "N", "waitRepairQty": "0",
     "waitRepairFlag": "N", "poOptTargetFlag": "N", "qltyMgtTargetFlag": "N"},
]

PRICE_ROWS = [
    {"checkEnabled": "Y", "itemType": "Q", "inventoryItemId": "3468281", "organizationId": "20001",
     "item": "QDAE70594", "categoryGroup": "Q4.LED Lamp", "exceptionFlag": "", "exceptionReasonDesc": "",
     "rate": "1", "usdConOrgPrice": "532.4", "usdS01": "577.9", "usdS02": "577.9", "usdS03": "", "usdS04": "",
     "usdS05": "532.4", "usdS06": "", "lcaS05": "695382.6", "lcbS05": "3570.6",
     "lowestUnitPrice": "577.9", "unitPriceGap": "8.54620586025544703230653643876784372652",
     "lowestUnitPriceOrgCode": "S02", "basicPriceRate": "10", "poOptTarget": "N", "gapInterlockPer": "5",
     "reqAvailFlag": "N", "stdPriceGap": "10"},
]

TARGET_ROWS = [
    {"item": "QCAD20056", "inventoryItemId": "2863114", "itemStatus": "StopPO", "disuseFlag": "N",
     "minOrderQty": "", "fullLeadTime": "120", "fullLeadTimeFlag": "Y", "issueCount": "0",
     "changeComment": "", "lastUpdateDate": "20260920060235000", "lastUpdatedBy": "EMS System"},
    {"item": "QDAE70594", "inventoryItemId": "3468281", "itemStatus": "Active", "disuseFlag": "N",
     "minOrderQty": "", "fullLeadTime": "30", "fullLeadTimeFlag": "Y", "issueCount": "6",
     "changeComment": "Changed: cycle quantity too low", "lastUpdateDate": "20260911103642000", "lastUpdatedBy": "Employee 101"},
]

DETAIL_ITEM = [
    {"item": "QCAD20056", "itemStatus": "StopPO", "stopPo": "Stop Production",
     "stopPoDesc": "AltModel:CDQ2YA32-30DCMZ", "stopPoRequestor": "****",
     "implementedDate": "20180925040831000", "unitPriceSp": "0"},
]


def col(body: str, name: str) -> str:
    found = re.search(rf'<Col id="{re.escape(name)}">([^<]*)</Col>', body)
    return found.group(1) if found else ""


def dataset(body: str, name: str) -> str:
    return body.split(f'id="{name}"')[1].split("</Dataset>")[0]


def reply(**datasets: list[dict[str, Any]]) -> httpx.Response:
    xml = serialize_xml(parameters={"errorCode": "1", "errorMsg": ""}, datasets=datasets)
    return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})


class FakeLogin:
    calls = 0

    def __call__(self) -> tuple[requests.Session, object]:
        self.calls += 1
        session = requests.Session()
        session.cookies.set("JSESSIONID", "qc1", domain="ems.qcode.test", path="/")
        return session, ALICE


@pytest.fixture
def login(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeLogin]:
    monkeypatch.setenv("EMS_BASE_URL", BASE)
    fake = FakeLogin()
    set_ems_session(BASE, SharedEmsSession(BASE, EmsSession(fake), max_concurrent=2))  # type: ignore[arg-type]
    yield fake
    reset_ems_sessions()


async def run(name: str, inputs: dict[str, Any]) -> tuple[str, Any]:
    wf = load_workflow_from_file(WORKFLOWS_DIR / f"{name}.yml")
    assert WorkflowValidator(wf).validate() == []
    wf.connectors["ems"].limits.min_interval = "0s"  # no 3 s pacing in tests
    connectors = build_connectors(wf)
    try:
        _, status, ctx = await WorkflowScheduler(workflow=wf, connectors=connectors).run(inputs=inputs)
    finally:
        await close_connectors(connectors)
    return status, ctx


@respx.mock
async def test_po_price_sends_item_list_with_responsibility(login: FakeLogin) -> None:
    bodies: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        bodies.append(request.content.decode("utf-8"))
        return reply(ds_list=PRICE_ROWS)

    respx.post(PRICE_URL).mock(side_effect=answer)
    status, ctx = await run("item-po-price", {"item_codes": ["QDAE70594", "QCAD28923", "QCAD73380"]})
    assert status == "success", ctx.step_outputs
    assert len(bodies) == 1  # every code in one call
    search = dataset(bodies[0], "ds_search")
    assert col(search, "responsibilityId") == "69966"
    assert col(search, "userId") == "600001"
    assert (col(search, "itemType"), col(search, "itemYn")) == ("Q", "Y")
    assert re.findall(r'<Col id="item">([^<]*)</Col>', dataset(bodies[0], "ds_item")) == [
        "QDAE70594", "QCAD28923", "QCAD73380",
    ]
    [row] = ctx.step_outputs["prices"]
    assert row["item"] == "QDAE70594"
    assert row["unit_price_po_usd"] == "532.4"
    assert (row["lowest_unit_price"], row["lowest_unit_price_org"]) == ("577.9", "S02")
    assert row["site_columns"]["usdS01"] == "577.9" and row["gap_interlock_pct"] == "5"
    assert not any(k.startswith(("lca", "lcb", "price_lca")) for k in row)  # USD only at the top level


@respx.mock
async def test_target_maps_moq_and_lead_time(login: FakeLogin) -> None:
    bodies: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        bodies.append(request.content.decode("utf-8"))
        return reply(ds_StockInfomation=TARGET_ROWS)

    respx.post(TARGET_URL).mock(side_effect=answer)
    status, ctx = await run("item-target", {"item_codes": ["QDAE70594", "QCAD20056"], "org_code": "S05"})
    assert status == "success", ctx.step_outputs
    assert len(bodies) == 1
    search = dataset(bodies[0], "ds_search")
    assert col(search, "orgCode") == "S05"
    assert (col(search, "itemYn"), col(search, "privFlag"), col(search, "accelerationFlag")) == ("Y", "N", "Y")
    rows = {r["item"]: r for r in ctx.step_outputs["target"]}
    assert rows["QCAD20056"]["lead_time_days"] == "120"
    assert rows["QDAE70594"]["lead_time_days"] == "30"
    assert rows["QDAE70594"]["target_change_comment"] == "Changed: cycle quantity too low"
    assert rows["QCAD20056"]["min_order_qty"] == ""


@respx.mock
@pytest.mark.parametrize("name", ["item-po-price", "item-target"])
async def test_batch_workflows_reject_empty_or_over_100(login: FakeLogin, name: str) -> None:
    route = respx.post(url__regex=r".*")
    for codes in ([], [f"Q{i:08d}" for i in range(101)]):
        status, _ = await run(name, {"item_codes": codes})
        assert status == "failed"
    assert route.called is False and login.calls == 0


@respx.mock
async def test_qcode_check_joins_all_apis_and_asks_item_detail_only_for_stop_po(login: FakeLogin) -> None:
    detail_bodies: list[str] = []
    interlock_bodies: list[str] = []

    def interlocks(request: httpx.Request) -> httpx.Response:
        interlock_bodies.append(request.content.decode("utf-8"))
        return reply(ds_Rtn=INTERLOCK_ROWS)

    def detail(request: httpx.Request) -> httpx.Response:
        detail_bodies.append(request.content.decode("utf-8"))
        # Real item-detail: ds_Summary may be one empty row.
        return reply(ds_Item=DETAIL_ITEM, ds_Inv=[{"priceRegStatus": "No unit price"}], ds_Summary=[{}])

    respx.post(STOCK_URL).mock(return_value=reply(ds_result=STOCK_ROWS))
    respx.post(INTERLOCKS_URL).mock(side_effect=interlocks)
    respx.post(PRICE_URL).mock(return_value=reply(ds_list=PRICE_ROWS))
    respx.post(TARGET_URL).mock(return_value=reply(ds_StockInfomation=TARGET_ROWS))
    respx.post(DETAIL_URL).mock(side_effect=detail)

    status, ctx = await run("qcode-check", {"item_codes": ["QDAE70594", "QCAD20056", "QNONE0000"]})
    assert status == "success", ctx.step_outputs
    assert col(dataset(interlock_bodies[0], "ds_Search"), "invItemList") == "3468281,2863114"
    # item-detail only for the code under Stop PO.
    assert len(detail_bodies) == 1
    assert col(dataset(detail_bodies[0], "ds_Input"), "inventoryItemId") == "2863114"

    rows = {r["item"]: r for r in ctx.step_outputs["result"]}
    assert set(rows) == {"QDAE70594", "QCAD20056"}  # QNONE0000 unknown to EMS

    stopped = rows["QCAD20056"]
    assert stopped["stop_po_flag"] == "Y" and stopped["unit_price_status_code"] == "UP005"
    assert stopped["stop_po_reason"] == "Stop Production"
    assert stopped["stop_po_desc"] == "AltModel:CDQ2YA32-30DCMZ"
    assert stopped["stop_po_requestor"] == "****"
    assert stopped["lead_time_days"] == "120" and stopped["red_flag"] == "Y"

    priced = rows["QDAE70594"]
    assert priced["unit_price_status_code"] == "UP001"
    assert priced["unit_price_po_usd"] == "532.4"
    assert priced["ref_price"] == "536.065"
    assert priced["lead_time_days"] == "30"
    assert priced["fdm_url"].endswith("241373772")
    assert "stop_po_reason" not in priced


@respx.mock
async def test_qcode_check_skips_item_detail_when_nothing_is_stopped(login: FakeLogin) -> None:
    active = [dict(r, stopPoFlag="N") for r in INTERLOCK_ROWS]
    respx.post(STOCK_URL).mock(return_value=reply(ds_result=STOCK_ROWS))
    respx.post(INTERLOCKS_URL).mock(return_value=reply(ds_Rtn=active))
    respx.post(PRICE_URL).mock(return_value=reply(ds_list=PRICE_ROWS))
    respx.post(TARGET_URL).mock(return_value=reply(ds_StockInfomation=TARGET_ROWS))
    detail = respx.post(DETAIL_URL)

    status, ctx = await run("qcode-check", {"item_codes": ["QDAE70594", "QCAD20056"]})
    assert status == "success", ctx.step_outputs
    assert detail.called is False
    assert len(ctx.step_outputs["result"]) == 2


@respx.mock
async def test_qcode_check_stops_when_ems_knows_no_code(login: FakeLogin) -> None:
    respx.post(STOCK_URL).mock(return_value=reply(ds_result=[]))
    interlocks = respx.post(INTERLOCKS_URL)
    status, _ = await run("qcode-check", {"item_codes": ["QNONE0000"]})
    assert status == "failed"
    assert interlocks.called is False


BUYER_URL = f"{BASE}/ems/purchasing/item/popup_retrieve.do"


@respx.mock
async def test_item_buyer_calls_item_popup_per_code_and_maps_the_buyer(login: FakeLogin) -> None:
    bodies: list[str] = []
    # QCAC91119: item-popup row, bought through SUPPLYONE, buyer 7000001 = VH000003.
    # QCAD91015: real row too, the company buys it (poOwnership empty), buyer 7000002 = VH500009.
    rows = {
        "QCAC91119": {"item": "QCAC91119", "buyerId": "7000001", "buyerName": "Employee 104",
                      "poOwnership": "SUPPLYONE", "poType": "Not purchasable", "poTypeCode": "PT003", "itemStatus": "StopPO",
                      "poWaitingQty": "0", "notReceivingQty": "0", "isDiscontinuedItem": "N"},
        "QCAD91015": {"item": "QCAD91015", "buyerId": "7000002", "buyerName": "Employee 105",
                      "poOwnership": "", "poType": "Mua lại công ty ban đầu", "poTypeCode": "PT003",
                      "itemStatus": "Active", "poWaitingQty": "0", "notReceivingQty": "0", "isDiscontinuedItem": "N"},
    }

    def answer(request: httpx.Request) -> httpx.Response:
        body = request.content.decode("utf-8")
        bodies.append(body)
        return reply(ds_List=[rows[col(dataset(body, "ds_Search"), "item")]])

    respx.post(BUYER_URL).mock(side_effect=answer)
    status, ctx = await run("item-buyer", {"item_codes": ["QCAC91119", "QCAD91015"]})
    assert status == "success", ctx.step_outputs
    assert len(bodies) == 2  # one call per code
    assert col(dataset(bodies[0], "ds_Search"), "itemType") == "Q"
    assert col(dataset(bodies[0], "ds_Search"), "enabledFlag") == "PO"
    out = {r["item"]: r for r in ctx.step_outputs["buyers"]}
    assert (out["QCAC91119"]["buyer_id"], out["QCAC91119"]["po_ownership"]) == ("7000001", "SUPPLYONE")
    assert out["QCAC91119"]["buyer_name"] == "Employee 104"
    assert (out["QCAD91015"]["buyer_id"], out["QCAD91015"]["po_ownership"]) == ("7000002", "")


@respx.mock
async def test_item_buyer_rejects_empty_or_over_50(login: FakeLogin) -> None:
    route = respx.post(url__regex=r".*")
    for codes in ([], [f"Q{i:08d}" for i in range(51)]):
        status, _ = await run("item-buyer", {"item_codes": codes})
        assert status == "failed"
    assert route.called is False and login.calls == 0
