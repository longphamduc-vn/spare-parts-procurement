"""Tests for workflows/item-interlocks.yml and workflows/item-detail.yml."""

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

BASE = "http://ems.status.test"
INTERLOCKS_URL = f"{BASE}/ems/purchasing/item_po_status/list.do"
DETAIL_URL = f"{BASE}/ems/spare_parts/item_detail/retrieve.do"

WORKFLOWS_DIR = Path(__file__).resolve().parents[2] / "workflows"
INTERLOCKS_WF = WORKFLOWS_DIR / "item-interlocks.yml"
DETAIL_WF = WORKFLOWS_DIR / "item-detail.yml"

INTERLOCK_ROWS = [
    {
        "item": "QTEST0001",
        "inventoryItemId": "1001",
        "stopPoFlag": "Y",
        "disuseInventoryFlag": "N",
        "agingInterlockFlag": "Y",
        "unitPriceStatusCode": "UP004",
        "unitPriceFlag": "N",
        "transferFlag": "Y",
        "transferQty": "3",
        "waitRepairFlag": "N",
        "waitRepairQty": "0",
        "poOptTargetFlag": "Y",
        "inventoryItemStatusCode": "Active",
    },
    {
        "item": "QTEST0002",
        "inventoryItemId": "1002",
        "stopPoFlag": "N",
        "disuseInventoryFlag": "N",
        "agingInterlockFlag": "N",
        "unitPriceStatusCode": "UP001",
        "unitPriceFlag": "Y",
        "transferFlag": "N",
        "transferQty": "0",
        "waitRepairFlag": "Y",
        "waitRepairQty": "2",
        "poOptTargetFlag": "N",
        "inventoryItemStatusCode": "Active",
    },
]

DETAIL_DS_ITEM = [
    {
        "item": "QTEST0001",
        "stopPo": "Y",
        "stopPoDesc": "EOL by maker",
        "unitPricePo": "142.50",
        "unitPriceSp": "130.00",
        "alterItem": "QTEST9999",
        "minOrderQty": "5",
        "vendorName": "ACME VENDOR",
        "onhandQuantity": "10",
        "allocatedQuantity": "2",
        "availableQuantity": "8",
        "uomCode": "EA",
        "fdmUrl": "http://fdm/doc/1",
    },
]

DETAIL_DS_INV = [
    {
        "priceRegStatus": "No Price",
        "buyItemType": "Individual Management",
        "requestQty": "4",
        "poWaitingQty": "6",
        "notReceivingQty": "1",
        "holdReasonContent": "Waiting review",
    },
]


def col(body: str, name: str) -> str:
    found = re.search(rf'<Col id="{re.escape(name)}">([^<]*)</Col>', body)
    return found.group(1) if found else ""


class FakeLogin:
    calls = 0

    def __call__(self) -> tuple[requests.Session, object]:
        self.calls += 1
        session = requests.Session()
        session.cookies.set("JSESSIONID", "st1", domain="ems.status.test", path="/")
        return session, ALICE


@pytest.fixture
def login(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeLogin]:
    monkeypatch.setenv("EMS_BASE_URL", BASE)
    fake = FakeLogin()
    set_ems_session(BASE, SharedEmsSession(BASE, EmsSession(fake), max_concurrent=2))  # type: ignore[arg-type]
    yield fake
    reset_ems_sessions()


async def run(wf_path: Path, inputs: dict[str, Any] | None = None) -> tuple[str, Any]:
    wf = load_workflow_from_file(wf_path)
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
async def test_item_interlocks_sends_inv_item_list_and_maps_columns(login: FakeLogin) -> None:
    bodies: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        bodies.append(request.content.decode("utf-8"))
        xml = serialize_xml(
            parameters={"errorCode": "1", "errorMsg": ""},
            datasets={"ds_Rtn": INTERLOCK_ROWS},
        )
        return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})

    respx.post(INTERLOCKS_URL).mock(side_effect=answer)
    status, ctx = await run(INTERLOCKS_WF, {"inventory_item_ids": ["1001", "1002"]})
    assert status == "success", ctx.step_outputs
    assert len(bodies) == 1
    ds_search = bodies[0].split('id="ds_Search"')[1].split("</Dataset>")[0]
    assert col(ds_search, "invItemList") == "1001,1002"
    assert col(ds_search, "organizationId") == "20001"
    assert ctx.step_outputs["interlocks"] == [
        {
            "item": "QTEST0001",
            "stop_po_flag": "Y",
            "disuse_inventory_flag": "N",
            "aging_flag": "Y",
            "unit_price_status_code": "UP004",
            "unit_price_flag": "N",
            "transfer_flag": "Y",
            "transfer_qty": "3",
            "wait_repair_flag": "N",
            "wait_repair_qty": "0",
            "po_opt_target_flag": "Y",
            "quality_mgt_target_flag": None,
            "item_status_code": "Active",
        },
        {
            "item": "QTEST0002",
            "stop_po_flag": "N",
            "disuse_inventory_flag": "N",
            "aging_flag": "N",
            "unit_price_status_code": "UP001",
            "unit_price_flag": "Y",
            "transfer_flag": "N",
            "transfer_qty": "0",
            "wait_repair_flag": "Y",
            "wait_repair_qty": "2",
            "po_opt_target_flag": "N",
            "quality_mgt_target_flag": None,
            "item_status_code": "Active",
        },
    ]


@respx.mock
@pytest.mark.parametrize("ids", [[], [str(i) for i in range(101)]])
async def test_item_interlocks_rejects_empty_or_over_100(
    login: FakeLogin, ids: list[str]
) -> None:
    route = respx.post(INTERLOCKS_URL)
    status, _ = await run(INTERLOCKS_WF, {"inventory_item_ids": ids})
    assert status == "failed"
    assert route.called is False and login.calls == 0


@respx.mock
async def test_item_detail_merges_datasets_and_maps_columns(login: FakeLogin) -> None:
    bodies: list[str] = []

    def answer(request: httpx.Request) -> httpx.Response:
        bodies.append(request.content.decode("utf-8"))
        xml = serialize_xml(
            parameters={"errorCode": "1", "errorMsg": ""},
            datasets={
                "ds_Item": DETAIL_DS_ITEM,
                "ds_Inv": DETAIL_DS_INV,
                "ds_Summary": [{}],
            },
        )
        return httpx.Response(200, text=xml, headers={"Content-Type": "application/xml"})

    respx.post(DETAIL_URL).mock(side_effect=answer)
    status, ctx = await run(DETAIL_WF, {"inventory_item_id": "1001"})
    assert status == "success", ctx.step_outputs
    assert len(bodies) == 1
    ds_input = bodies[0].split('id="ds_Input"')[1].split("</Dataset>")[0]
    assert col(ds_input, "inventoryItemId") == "1001"
    assert col(ds_input, "organizationId") == "20001"
    assert ctx.step_outputs["detail"] == [
        {
            "item": "QTEST0001",
            "stop_po": "Y",
            "stop_po_desc": "EOL by maker",
            "stop_po_requestor": None,
            "stop_po_implemented_at": None,
            "price_reg_status": "No Price",
            "unit_price_po": "142.50",
            "unit_price_sp": "130.00",
            "alternate_item": "QTEST9999",
            "min_order_qty": "5",
            "buy_item_type": "Individual Management",
            "vendor_name": "ACME VENDOR",
            "request_qty": "4",
            "po_standby_qty": "6",
            "po_remained_qty": "1",
            "onhand_qty": "10",
            "allocated_qty": "2",
            "available_qty": "8",
            "uom": "EA",
            "fdm_url": "http://fdm/doc/1",
            "hold_reason": "Waiting review",
        }
    ]


@respx.mock
@pytest.mark.parametrize("inv_id", ["", "   "])
async def test_item_detail_requires_inventory_item_id(login: FakeLogin, inv_id: str) -> None:
    route = respx.post(DETAIL_URL)
    status, _ = await run(DETAIL_WF, {"inventory_item_id": inv_id})
    assert status == "failed"
    assert route.called is False and login.calls == 0
