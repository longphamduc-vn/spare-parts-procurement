"""End-to-end test of spare-parts-replenishment-check against a mocked EMS.

Responses follow the structure of the real EMS screen trace (workflows/dta.yaml); the
values are invented. Three codes are checked: one in stock, one under Stop PO and one
that EMS does not know. The workflow only collects and joins the raw EMS data.
"""

import re
from pathlib import Path
from typing import Any

import httpx
import pytest

from opsflow.connectors.nexacro.codec_xml import serialize_xml
from opsflow.connectors.nexacro.connector import NexacroConnector
from opsflow.core.parser import load_workflow_from_file
from opsflow.core.scheduler import WorkflowScheduler
from opsflow.core.validator import WorkflowValidator

WF_PATH = Path("workflows/spare-parts-replenishment-check.yml")
BASE = "http://ems.test.local"

ITEMS: dict[str, dict[str, Any]] = {
    # Short 10 (target 16, onhand 6), MOQ 4 -> order 12.
    "QTEST00001": {
        "inv": "1001", "onhand": "6", "target": "16", "moq": "4", "price": "5.41", "stop_po": "N", "stop_desc": "",
        "po_remained": "0", "request": "", "usage_1y": "2",
    },
    # Short 4 but Stop PO.
    "QTEST00002": {
        "inv": "1002", "onhand": "0", "target": "6", "moq": "", "price": "285", "stop_po": "Y", "stop_desc": "EOL by maker",
        "po_remained": "2", "request": "", "usage_1y": "0",
    },
}
UNKNOWN = "QTEST00009"


def xml(datasets: dict[str, list[dict[str, Any]]]) -> str:
    return serialize_xml(parameters={"errorCode": "1", "errorMsg": ""}, datasets=datasets)


def cols(body: str, col: str) -> list[str]:
    return re.findall(rf'<Col id="{col}">([^<]*)</Col>', body)


class FakeEms:
    """Answers the six EMS services the workflow calls and records each request body."""

    def __init__(self, session_ok: bool = True) -> None:
        self.session_ok = session_ok
        self.calls: list[tuple[str, str]] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        body = request.content.decode("utf-8")
        self.calls.append((path, body))
        if not self.session_ok:
            return httpx.Response(200, text="<!DOCTYPE html><html><body>EMS login</body></html>")
        if path.endswith("/ems/stock_management/target_stock/get_priv_flag.do"):
            return self._ok({"ds_result": [{"xResult": "N"}]})
        if path.endswith("/ems/spare_parts/stock_status/search.do"):
            rows = [
                {
                    "itemName": code, "organizationId": "20001", "inventoryItemId": v["inv"], "itemDescription": f"Part {code}",
                    "itemStatus": "Active", "uomCode": "EA", "maker": "MAKER CORP", "catalogGroupName": "Q4.Test",
                    "model": f"M-{code[-2:]}", "supplierName": "SUPPLIER_VD777770", "onhandQuantity": v["onhand"],
                    "allocatedQuantity": "0", "availableQuantity": v["onhand"], "unitPriceNew": v["price"],
                    "fdmUrl": f"http://fdm.example.corp/drawing?code={code}", "waitRepairQty": "0",
                    "availableTransferQtyAll": "0", "disuseFlag": "N", "periodicFlag": "Y", "redFlag": "N",
                }
                for code, v in ITEMS.items()
                if code in cols(body, "item")
            ]
            return self._ok({"ds_result": rows})
        if path.endswith("/ems/stock_management/target_stock/search.do"):
            rows = [
                {"item": code, "targetQty": v["target"], "logicQty": "1", "minOrderQty": "", "fullLeadTime": "30",
                 "orderBufDay": "20261201", "manager": "Parts Manager", "purchaseRequisitionQty": "", "holdReasonContent": ""}
                for code, v in ITEMS.items()
                if code in cols(body, "item")
            ]
            return self._ok({"ds_StockInfomation": rows})
        if path.endswith("/ems/purchasing/item_po_status/list.do"):
            ids = (cols(body, "invItemList") or [""])[0].split(",")
            rows = [
                {"item": code, "disuseInventoryFlag": "N", "inventoryItemStatusCode": "Active", "agingInterlockFlag": "N",
                 "unitPriceStatusCode": "UP001", "buyerId": "B1", "unitPriceFlag": "N", "stopPoFlag": v["stop_po"],
                 "transferQty": "0", "transferFlag": "N", "waitRepairQty": "0", "waitRepairFlag": "N",
                 "poOptTargetFlag": "N", "qltyMgtTargetFlag": "N"}
                for code, v in ITEMS.items()
                if v["inv"] in ids
            ]
            return self._ok({"ds_Rtn": rows})
        if path.endswith("/ems/spare_parts/item_detail/retrieve.do"):
            inv = cols(body, "inventoryItemId")[0]
            code, v = next((c, x) for c, x in ITEMS.items() if x["inv"] == inv)
            return self._ok({
                "ds_Item": [{"item": code, "vendorName": "PO VENDOR", "unitPriceSp": v["price"], "unitPricePo": v["price"],
                             "stopPo": v["stop_desc"] and "Y", "stopPoDesc": v["stop_desc"], "minOrderQty": v["moq"]}],
                "ds_Inv": [{"targetQty": v["target"], "requestQty": v["request"], "poWaitingQty": "0",
                            "notReceivingQty": v["po_remained"], "overQty": "-4", "fullLeadTimeNew": "30"}],
                "ds_Summary": [{"monthAvgUsage1y": v["usage_1y"], "monthAvgUsage3m": "1"}],
            })
        if path.endswith("/ems/purchasing/item/popup_retrieve.do"):
            code = cols(body, "item")[0]
            # Like the real popup: several datasets, and a similar code listed before the exact one.
            return self._ok({
                "ds_Search": [{"item": code, "itemType": "Q", "organizationId": "20001", "enabledFlag": "Y"}],
                "ds_List": [
                    {"item": f"{code}A", "buyerName": "Wrong Buyer", "poType": "PT001", "isDiscontinuedItem": "Y"},
                    {"item": code, "buyerName": "Buyer A", "poType": "PT003", "isDiscontinuedItem": "N"},
                ],
                "ds_Paging": [{"totalCount": "2"}],
            })
        return httpx.Response(404, text="not mocked")

    @staticmethod
    def _ok(datasets: dict[str, list[dict[str, Any]]]) -> httpx.Response:
        return httpx.Response(200, content=xml(datasets).encode("utf-8"), headers={"Content-Type": "application/xml"})

    def paths(self) -> list[str]:
        # The logical names of the services called (the paths are /ems/<name as folders>.do).
        return [p.split("/ems/", 1)[-1].removesuffix(".do").replace("/", ".") for p, _ in self.calls]


async def run(fake: FakeEms, codes: list[str]) -> tuple[str, Any]:
    wf = load_workflow_from_file(WF_PATH)
    assert WorkflowValidator(wf).validate() == []
    conn = NexacroConnector(
        name="ems",
        base_url=BASE,
        allowed_services=list(wf.connectors["ems"].allowed_services),
        limits={"max_concurrent": 3, "min_interval": "1ms"},
        headers={"Cookie": "JSESSIONID=TEST"},
    )
    conn.client = httpx.AsyncClient(base_url=BASE, transport=httpx.MockTransport(fake), headers={"Cookie": "JSESSIONID=TEST"})
    sched = WorkflowScheduler(workflow=wf, connectors={"ems": conn}, max_concurrency=3)
    _, status, ctx = await sched.run(inputs={"item_codes": codes, "organization_id": "20001", "user_id": "600001"})
    await conn.close()
    return status, ctx


@pytest.mark.asyncio
async def test_collects_raw_ems_data_for_every_item() -> None:
    fake = FakeEms()
    status, ctx = await run(fake, ["QTEST00001", "QTEST00002", UNKNOWN])
    assert status == "success", ctx.step_outputs

    # Session checked first; no login call anywhere.
    assert fake.paths()[0] == "stock_management.target_stock.get_priv_flag"
    assert not any("login" in p.lower() for p in fake.paths())
    # PO interlocks in one call with every inventory id; item detail and master once per known item.
    po_body = next(b for p, b in fake.calls if p.endswith("/ems/purchasing/item_po_status/list.do"))
    assert cols(po_body, "invItemList") == ["1001,1002"]
    detail_ids = sorted(cols(b, "inventoryItemId")[0] for p, b in fake.calls if p.endswith("/ems/spare_parts/item_detail/retrieve.do"))
    assert detail_ids == ["1001", "1002"]
    assert fake.paths().count("purchasing.item.popup_retrieve") == 2

    rows = {r["item_code"]: r for r in ctx.step_outputs["combine_all_data"]}
    assert list(rows) == ["QTEST00001", "QTEST00002", UNKNOWN]  # every requested code, in order

    # Raw EMS values from the five screens, joined per item; no calculation in the workflow.
    buy = rows["QTEST00001"]
    assert (buy["inventory_item_id"], buy["onhand_qty"], buy["unit_price"]) == ("1001", "6", "5.41")
    assert (buy["target_qty"], buy["manager_name"]) == ("16", "Parts Manager")
    assert (buy["stop_po_flag"], buy["buyer_id"]) == ("N", "B1")
    assert (buy["po_vendor_name"], buy["min_order_qty"], buy["usage_month_avg_1y"]) == ("PO VENDOR", "4", "2")
    assert buy["detail_loaded"] is True
    # Item master: the exact code's row, not the similar code listed first.
    assert (buy["buyer_name"], buy["po_type"], buy["discontinued_flag"]) == ("Buyer A", "PT003", "N")
    assert "action" not in buy and "order_qty" not in buy

    blocked = rows["QTEST00002"]
    assert (blocked["stop_po_flag"], blocked["stop_po_desc"], blocked["po_remained_qty"]) == ("Y", "EOL by maker", "2")

    # A code EMS does not know keeps its row, with no EMS data.
    assert rows[UNKNOWN] == {"item_code": UNKNOWN}


@pytest.mark.asyncio
async def test_stock_status_and_target_stock_send_the_screen_filters() -> None:
    fake = FakeEms()
    status, _ = await run(fake, ["QTEST00001", "QTEST00002"])
    assert status == "success"

    stock_status = next(b for p, b in fake.calls if p.endswith("/ems/spare_parts/stock_status/search.do"))
    assert (cols(stock_status, "itemCond"), cols(stock_status, "optimizeFlag"), cols(stock_status, "optimizedApplyDate")) == (
        ["Y"], ["Y"], ["20210316"],
    )
    assert cols(stock_status, "item") == ["QTEST00001", "QTEST00002"]

    target_stock = next(b for p, b in fake.calls if p.endswith("/ems/stock_management/target_stock/search.do"))
    assert (cols(target_stock, "optimizeFlag"), cols(target_stock, "optimizedApplyDate"), cols(target_stock, "privFlag")) == (
        ["Y"], ["20210316"], ["N"],
    )


@pytest.mark.asyncio
async def test_stops_when_the_ems_session_is_not_logged_in() -> None:
    fake = FakeEms(session_ok=False)
    status, ctx = await run(fake, ["QTEST00001"])
    assert status == "failed"
    # Only the session check was sent: nothing else ran on an expired session.
    assert fake.paths() == ["stock_management.target_stock.get_priv_flag"]
    assert "combine_all_data" not in ctx.step_outputs
