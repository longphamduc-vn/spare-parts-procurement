"""Inventory and spare parts business simulation handlers."""

import json
import time
from typing import Any

from ems_sim.config import settings
from ems_sim.database.repository import SimulationRepository
from ems_sim.engine.handlers.item_view import ItemFacts, fixture_cols
from ems_sim.models.definition import ApiDefinition
from ems_sim.models.entities import Item, PurchaseRequest
from ems_sim.models.protocol import Dataset, NexacroRequest, NexacroResponse


async def search_stock_status(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Spare parts stock status (stock-status spare_parts.stock_status.search) from the simulator's items and stock.

    Q-codes in ds_ItemInfo: exactly those items (unknown codes give no row). Otherwise the
    description (contains) and the category code (its description is the item's catalog group).
    """
    search_row = request.get_first_row("ds_search")
    org_id = search_row.get("organizationId") or request.get_param("_ems_organizationId", "20001")
    codes = _codes(request, "ds_ItemInfo")
    if codes:
        items = await repo.get_items(codes, org_id)
    else:
        items = await repo.search_items(
            organization_id=org_id, item_desc=(search_row.get("itemDesc") or "").strip("% ") or None,
            limit=500,
        )
    facts = await _facts(repo, items)
    category = search_row.get("itemCategory") or ""
    if category and not codes:
        groups = _category_groups(category)
        facts = [f for f in facts if f.catalog_group in groups]
    cols = fixture_cols("spare_parts.stock_status.search", "ds_result")
    return _answer({"ds_result": (cols, [f.stock_row(cols) for f in facts])})


async def retrieve_item_detail(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Item detail (item-detail): ds_Item, ds_Inv, ds_Summary of the item with that inventoryItemId."""
    input_row = request.get_first_row("ds_Input")
    org_id = input_row.get("organizationId") or request.get_param("_ems_organizationId", "20001")
    items = await repo.get_items_by_inventory_id([str(input_row.get("inventoryItemId") or "")], org_id)
    facts = await _facts(repo, items)
    api = "spare_parts.item_detail.retrieve"
    out = {}
    for ds, build in (("ds_Item", "detail_item_row"), ("ds_Inv", "detail_inv_row"),
                      ("ds_Summary", "detail_summary_row")):
        cols = fixture_cols(api, ds)
        out[ds] = (cols, [getattr(f, build)(cols) for f in facts])
    return _answer(out)


async def target_stock_search(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Target stock (target-stock / target-stock detail stock_management.target_stock.search) of the items in ds_ItemInfo."""
    search_row = request.get_first_row("ds_search")
    org_id = search_row.get("organizationId") or request.get_param("_ems_organizationId", "20001")
    codes = _codes(request, "ds_ItemInfo")
    items = await repo.get_items(codes, org_id) if codes else await repo.search_items(
        organization_id=org_id, limit=500
    )
    facts = await _facts(repo, items)
    cols = fixture_cols(api_def.id, "ds_StockInfomation")
    return _answer({"ds_StockInfomation": (cols, [f.target_row(cols) for f in facts])})


async def po_unit_price_by_site(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """PO unit price per site (price-by-site spare_parts.po_price_by_site.list) of the items in ds_item."""
    search_row = request.get_first_row("ds_search")
    org_id = search_row.get("organizationId") or request.get_param("_ems_organizationId", "20001")
    facts = await _facts(repo, await repo.get_items(_codes(request, "ds_item"), org_id))
    cols = fixture_cols(api_def.id, "ds_list")
    return _answer({"ds_list": (cols, [f.price_row(cols) for f in facts])})


async def estimate_request_list(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Estimate request list. Fallback to fixture if needed."""
    return None


async def save_130_prv_data(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Save PRV review data (spare_parts.review.save)."""
    ds_param = request.get_dataset("ds_param")
    if ds_param and ds_param.rows:
        rows = ds_param.to_dict_list()
        for r in rows:
            prv_no = r.get("prvNo") or f"PRV-{int(time.time())}"
            item_id = r.get("item")
            inv_item_id = r.get("inventoryItemId")
            org_id = r.get("organizationId") or request.get_param("_ems_organizationId", "20001")
            try:
                qty = float(r.get("requestQty") or 1.0)
            except (ValueError, TypeError):
                qty = 1.0
            try:
                price = float(r.get("unitPrice") or 0.0)
            except (ValueError, TypeError):
                price = 0.0
            try:
                req_amt = float(r.get("reqAmount") or (qty * price))
            except (ValueError, TypeError):
                req_amt = qty * price
            req_name = r.get("requestorName") or request.get_param("_ems_userId", "")

            prv_entity = PurchaseRequest(
                prv_no=prv_no,
                item_id=item_id,
                inventory_item_id=inv_item_id,
                organization_id=org_id,
                request_qty=qty,
                unit_price=price,
                req_amount=req_amt,
                requestor_id=r.get("requestorId") or request.get_param("_ems_userId"),
                requestor_name=req_name,
                prv_status=r.get("prvStatus", "Confirm PO Review"),
                confirm_flag=r.get("confirmFlag", "Y"),
                data_payload=json.dumps(r, ensure_ascii=False),
            )
            await repo.save_purchase_request(prv_entity)

    # Standard Nexacro response parameters
    return NexacroResponse(
        params={
            "ErrorCode": "0",
            "errorCode": "1",
            "ErrorMsg": "",
            "errorMsg": "",
        },
        datasets={},
    )


def _po_input_row(request: NexacroRequest) -> dict[str, Any]:
    """The first row of ds_param, else of ds_search, else empty."""
    for name in ("ds_param", "ds_search"):
        ds = request.get_dataset(name)
        if ds and ds.rows:
            return ds.to_dict_list()[0]
    return {}


async def _saved_po_request(
    repo: SimulationRepository, prv_no: Any, item_id: Any, inv_item_id: Any, org_id: Any
) -> PurchaseRequest | None:
    """The saved purchase request by its number, else the first one of the item."""
    saved_req = await repo.get_purchase_request(prv_no) if prv_no else None
    if not saved_req and (item_id or inv_item_id):
        saved_list = await repo.find_purchase_requests(
            item_id=item_id, inventory_item_id=inv_item_id, organization_id=org_id
        )
        if saved_list:
            saved_req = saved_list[0]
    return saved_req


async def _po_item(repo: SimulationRepository, item_id: Any, inv_item_id: Any, org_id: Any) -> Item | None:
    """The item by its code, else by its inventory item id in the organization."""
    if item_id:
        return await repo.get_item(item_id)
    if inv_item_id:
        items = await repo.search_items(organization_id=org_id)
        return next((it for it in items if it.inventory_item_id == str(inv_item_id)), None)
    return None


def _float_or(raw: Any, default: float) -> float:
    try:
        return float(raw)
    except (ValueError, TypeError):
        return default


async def retrieve_po_request(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Retrieve PO request (spare_parts.po_request.retrieve)."""
    input_row = _po_input_row(request)
    item_id = input_row.get("item")
    inv_item_id = input_row.get("inventoryItemId")
    prv_no = input_row.get("prvNo")
    org_id = input_row.get("organizationId") or request.get_param("_ems_organizationId", "20001")

    saved_req = await _saved_po_request(repo, prv_no, item_id, inv_item_id, org_id)
    db_item = await _po_item(repo, item_id, inv_item_id, org_id)

    # Standard 96 columns for ds_param
    cols = [
        "checked", "prvNo", "confirmFlag", "prvStatus", "itemType", "item", "itemDesc",
        "itemStatus", "requestQty", "overShortageQty", "unitPrice", "reqAmount", "requestorName",
        "requestorDept", "requestDate", "reviewerName", "emNo", "emNoDesc", "budgetDeptCode",
        "requestComment", "reviewComment", "emNoBudget", "scheduledUseDate", "orderTypeDesc",
        "owningDept", "bufferZone", "wacCode", "wacDesc", "vendorName", "realLeadTime",
        "makerOnHand", "supplierStatus", "deliveryConfirmDate", "unitPriceStatus", "poRequestNo",
        "approvalInfo", "workOrder", "woDesc", "poNo", "poDate", "poQty", "poPrice",
        "poAmount", "receivingQty", "receivingDate", "poCancelFlag", "confirmDate", "confirmName",
        "commonStopFlag", "prvStatusCode", "itemTypeCode", "unitPiceStatusCode", "reqEstimateFlag",
        "prvComleteBtnFlag", "poRequestBtnFlag", "poChageBtnFlag", "prvSaveBtnFlag", "reviewerId",
        "instanceId", "requestorId", "requestorDeptCode", "inventoryItemId", "organizationId",
        "wipEntityId", "requisitionLineId", "txnGroupId", "lineLocationId", "poRequestM asterId",
        "orderType", "vendorId", "approverId", "attachment", "sscsAttachment", "budgetDept",
        "poRequestMasterId", "owningDepartmentId", "owningDeptCode", "rfqRequestMasterId",
        "fileCnt", "prvNoFlag", "sscsFileCnt", "reviewItemQty", "delayReasonName", "reqPoChgFlag",
        "overShortagePrvQty", "publicFlag", "periodicFlag", "addPoReason", "equipmentGroup",
        "updateEnable", "useDate", "reasonDesc", "reviewerFlag", "waitRepairQty", "partsUseTypeCode"
    ]

    # Synthesize response record based on input + DB state
    resolved_item = item_id or (db_item.id if db_item else (saved_req.item_id if saved_req else "QCAD61047"))
    resolved_desc = (
        (db_item.description if db_item and db_item.description else None)
        or input_row.get("itemDesc")
        or "Pneumatic Cylinder ** MXQ16-100B, MAKER-03, Inner Diameter:16㎜"
    )
    resolved_inv_id = (
        inv_item_id
        or (db_item.inventory_item_id if db_item and db_item.inventory_item_id else None)
        or (saved_req.inventory_item_id if saved_req else "10001")
    )
    resolved_qty = _float_or(input_row.get("requestQty") or (saved_req.request_qty if saved_req else 3), 3.0)
    resolved_price = _float_or(input_row.get("unitPrice") or (saved_req.unit_price if saved_req else 3150), 3150.0)
    resolved_amt = _float_or(input_row.get("reqAmount") or (resolved_qty * resolved_price), resolved_qty * resolved_price)

    row_data = {
        "checked": "1",
        "prvNo": prv_no or (saved_req.prv_no if saved_req else "Q2405-2244838"),
        "confirmFlag": input_row.get("confirmFlag", "Y"),
        "prvStatus": "Confirm PO Review",
        "itemType": "Invidual Management",
        "item": resolved_item,
        "itemDesc": resolved_desc,
        "itemStatus": "",
        "requestQty": str(int(resolved_qty) if resolved_qty.is_integer() else resolved_qty),
        "overShortageQty": "",
        "unitPrice": str(int(resolved_price) if resolved_price.is_integer() else resolved_price),
        "reqAmount": str(int(resolved_amt) if resolved_amt.is_integer() else resolved_amt),
        "requestorName": input_row.get("requestorName", "Employee 039"),
        "requestorDept": input_row.get("requestorDept", "SITE-A Assy Technology PE/PF Unit B1"),
        "requestDate": input_row.get("requestDate", "20240529134226000"),
        "reviewerName": input_row.get("reviewerName", "Employee 039"),
        "emNo": input_row.get("emNo", "FABMTL22BP0102"),
        "emNoDesc": input_row.get("emNoDesc", ""),
        "budgetDeptCode": input_row.get("budgetDeptCode", ""),
        "requestComment": input_row.get("requestComment", ""),
        "reviewComment": input_row.get("reviewComment", ""),
        "emNoBudget": input_row.get("emNoBudget", "SITE-A Assy Technology Stock Part 1"),
        "scheduledUseDate": input_row.get("scheduledUseDate", "20240603000000000"),
        "orderTypeDesc": input_row.get("orderTypeDesc", "Ready-to-use"),
        "owningDept": input_row.get("owningDept", "SITE-A Assy Technology Unit 2"),
        "realLeadTime": "",
        "makerOnHand": "",
        "supplierStatus": "",
        "deliveryConfirmDate": "",
        "unitPriceStatus": "Price Registration",
        "poRequestNo": "",
        "approvalInfo": "",
        "workOrder": input_row.get("workOrder", ""),
        "woDesc": input_row.get("woDesc", ""),
        "poNo": "",
        "poDate": "",
        "poQty": "",
        "poPrice": "",
        "poAmount": "",
        "receivingQty": "",
        "receivingDate": "",
        "poCancelFlag": "",
        "confirmDate": input_row.get("confirmDate", "20260921000000000"),
        "confirmName": "",
        "commonStopFlag": "",
        "prvStatusCode": input_row.get("prvStatusCode", "QP007"),
        "itemTypeCode": input_row.get("itemTypeCode", "N001"),
        "unitPiceStatusCode": "",
        "reqEstimateFlag": "",
        "prvComleteBtnFlag": "",
        "poRequestBtnFlag": "",
        "poChageBtnFlag": "",
        "prvSaveBtnFlag": "",
        "reviewerId": input_row.get("reviewerId", "600001"),
        "instanceId": input_row.get("instanceId", "5771628"),
        "requestorId": input_row.get("requestorId", "600001"),
        "requestorDeptCode": input_row.get("requestorDeptCode", "62014"),
        "inventoryItemId": str(resolved_inv_id),
        "organizationId": org_id,
        "wipEntityId": "",
        "requisitionLineId": "",
        "txnGroupId": input_row.get("txnGroupId", "325911141"),
        "lineLocationId": "",
        "poRequestM asterId": "",
        "orderType": input_row.get("orderType", "T001"),
        "vendorId": input_row.get("vendorId", "2475273"),
        "approverId": input_row.get("approverId", "600001"),
        "attachment": "",
        "sscsAttachment": "",
        "budgetDept": input_row.get("budgetDept", "SITE-A Assy Technology Stock Part 1"),
        "poRequestMasterId": "",
        "owningDepartmentId": input_row.get("owningDepartmentId", "977596"),
        "owningDeptCode": "",
        "rfqRequestMasterId": "",
        "fileCnt": "",
        "prvNoFlag": "N",
        "sscsFileCnt": "",
        "reviewItemQty": str(int(resolved_qty) if resolved_qty.is_integer() else resolved_qty),
        "delayReasonName": "",
        "reqPoChgFlag": "",
        "overShortagePrvQty": "",
        "publicFlag": input_row.get("publicFlag", "N"),
        "periodicFlag": input_row.get("periodicFlag", "N"),
        "addPoReason": input_row.get("addPoReason", "3ea NG"),
        "equipmentGroup": input_row.get("equipmentGroup", "MTL"),
        "updateEnable": input_row.get("updateEnable", "N"),
        "useDate": input_row.get("useDate", "20241011"),
        "reasonDesc": input_row.get("reasonDesc", "R001"),
        "reviewerFlag": "N",
        "waitRepairQty": "0",
        "partsUseTypeCode": "N001",
    }

    ds_out = Dataset.from_dict_list(cols, [row_data])
    return NexacroResponse(
        params={
            "ErrorCode": "0",
            "errorCode": "1",
            "ErrorMsg": "",
            "errorMsg": "",
        },
        datasets={"ds_param": ds_out},
    )


async def emergency_po_list(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Simulate Emergency PO search (spare_parts.emergency_po.list)."""
    return None


async def parts_transfer_req_list(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Simulate Parts Transfer Request search (spare_parts.transfer_request.list)."""
    return None


async def other_site_po_rev_req_list(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Simulate Other Site PO Review Request search (spare_parts.other_site_po_review.list)."""
    return None


async def retrieve_item_buy_main_list(
    request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition
) -> NexacroResponse | None:
    """Simulate Item Buy Main List search (spare_parts.buy_review.list)."""
    return None


def _codes(request: NexacroRequest, dataset: str) -> list[str]:
    """Item codes of a request dataset (column ``item``; a comma list counts as several)."""
    ds = request.get_dataset(dataset)
    rows = ds.to_dict_list() if ds and ds.rows else []
    return [c.strip() for r in rows for c in str(r.get("item") or "").split(",") if c.strip()]


async def _facts(repo: SimulationRepository, items: list) -> list[ItemFacts]:
    return [ItemFacts(it, await repo.get_inventory(it.id, it.organization_id)) for it in items]


def _category_groups(category: str) -> set[str]:
    """Catalog group names of a category code (the category list's description)."""
    path = settings.catalog_dir / "fixtures" / "common.popup.retrieve_category_code.json"
    if not path.exists():
        return set()
    ds = json.loads(path.read_text(encoding="utf-8-sig"))["response"]["datasets"]["ds_List"]
    rows = (dict(zip(ds["cols"], r, strict=False)) for r in ds["rows"])
    return {str(r["description"]) for r in rows if r.get("code") == category and r.get("description") is not None}


def _answer(datasets: dict[str, tuple]) -> NexacroResponse:
    return NexacroResponse.success(
        datasets={n: Dataset.from_dict_list(list(cols), rows) for n, (cols, rows) in datasets.items()}
    )
