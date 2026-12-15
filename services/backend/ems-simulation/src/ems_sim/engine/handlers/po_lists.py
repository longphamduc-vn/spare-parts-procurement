"""PO, PRV, emergency PO and issue lists by date range (the monthly EMS PO sync of procurement-api).

Each answer joins three sources for the requested dates: the sample lines of ``po_sample`` (one
fixed set per month of the last year), the PRVs the app saved in the simulator, and the captured
fixture rows of those dates (their real shapes stay in use). A request without a date range
answers the fixture, as before.
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from functools import cache
from typing import Any

from ems_sim.config import settings
from ems_sim.database.repository import SimulationRepository
from ems_sim.engine.handlers.item_view import blank_row, fixture_cols
from ems_sim.engine.handlers.po_sample import EMERGENCY, SampleLine, month_lines, months_in
from ems_sim.models.definition import ApiDefinition
from ems_sim.models.entities import PurchaseRequest
from ems_sim.models.protocol import Dataset, NexacroRequest, NexacroResponse

#: Issues follow the receipt by days or weeks: an issue month reads the lines of these months before.
ISSUE_LOOKBACK_MONTHS = 3


def _today() -> date:
    """The day the sample dates are relative to (tests set it)."""
    return date.today()


def _day(raw: Any) -> date | None:
    digits = str(raw or "").strip()[:8]
    try:
        return datetime.strptime(digits, "%Y%m%d").date() if len(digits) == 8 else None
    except ValueError:
        return None


def _range(request: NexacroRequest, dataset: str, start_key: str, end_key: str) -> tuple[date, date] | None:
    row = request.get_first_row(dataset)
    start, end = _day(row.get(start_key)), _day(row.get(end_key))
    return (start, end) if start and end and start <= end else None


def _ts(at: datetime | date | None) -> str:
    """EMS date-time text (yyyyMMddHHmmssSSS); "" when there is none."""
    if at is None:
        return ""
    if not isinstance(at, datetime):
        at = datetime.combine(at, datetime.min.time())
    return at.strftime("%Y%m%d%H%M%S") + "000"


def _num(value: float) -> str:
    return f"{value:g}"


@cache
def _captured(api_id: str, dataset: str) -> tuple[dict[str, str], ...]:
    path = settings.catalog_dir / "fixtures" / f"{api_id}.json"
    ds = json.loads(path.read_text(encoding="utf-8-sig"))["response"]["datasets"][dataset]
    return tuple(dict(zip(ds["cols"], row, strict=False)) for row in ds["rows"])


def _captured_between(api_id: str, dataset: str, date_col: str, span: tuple[date, date]) -> list[dict[str, str]]:
    return [dict(r) for r in _captured(api_id, dataset) if (d := _day(r.get(date_col))) and span[0] <= d <= span[1]]


def _rows(cols: tuple[str, ...], values: list[dict[str, str]]) -> list[dict[str, str]]:
    """Every column the real EMS answers, blank when the sample does not set it."""
    out = []
    for v in values:
        row = blank_row(cols)
        row.update({k: x for k, x in v.items() if k in row})
        out.append(row)
    return out


def _answer(dataset: str, cols: tuple[str, ...], rows: list[dict[str, str]]) -> NexacroResponse:
    return NexacroResponse.success(datasets={dataset: Dataset.from_dict_list(list(cols), rows)})


async def _lines(repo: SimulationRepository, org: str, months: list[date]) -> list[SampleLine]:
    items = await repo.search_items(organization_id=org, limit=500)
    today = _today()
    return [line for first in months for line in month_lines(first, items, today)]


async def _requested_between(repo: SimulationRepository, org: str, span: tuple[date, date]) -> list[SampleLine]:
    lines = await _lines(repo, org, months_in(*span))
    return [ln for ln in lines if span[0] <= ln.request_at.date() <= span[1]]


# --- rows of one line -----------------------------------------------------------------------


def _prv_values(ln: SampleLine) -> dict[str, str]:
    """The PRV detail / buy-review columns of a normal PO line."""
    price, po_qty = ln.item.price, ln.qty if ln.po_at else 0.0
    team_code, team = ln.team
    budget_code, budget = ln.budget
    return {
        "prvNo": ln.prv_no, "confirmFlag": "Y", "prvStatus": ln.case.prv_status, "prvStatusCode": ln.case.prv_code,
        "itemType": "Invidual Management", "itemTypeCode": "N001", "item": ln.item.code, "itemDesc": ln.description,
        "itemStatus": "Active", "requestQty": _num(ln.qty), "reviewItemQty": _num(ln.qty), "unitPrice": _num(price),
        "reqAmount": _num(round(price * ln.qty, 2)), "requestorId": ln.requestor[0], "requestorName": ln.requestor[1],
        "requestorDept": team, "requestorDeptCode": team_code, "requestDate": _ts(ln.request_at),
        "reviewerName": ln.requestor[1], "emNo": ln.em_no, "emNoDesc": "EM No FOR S/P : Sample line",
        "budgetDept": budget, "budgetDeptCode": budget_code, "emNoBudget": budget, "owningDept": team,
        "owningDeptCode": team_code, "requestComment": ln.comment,
        "scheduledUseDate": _ts(ln.request_at.date() + timedelta(days=30)), "orderType": "T001",
        "orderTypeDesc": "Ready-to-use", "vendorName": ln.item.supplier, "buyer": ln.item.buyer_name,
        "realLeadTime": str(ln.item.lead_time), "unitPriceStatus": "Price Registration", "unitPriceStatusCode": "UP001",
        "poRequestNo": ln.po_request_no, "poRequestMasterId": ln.wip_entity_id if ln.po_request_no else "",
        "workOrder": ln.wo_no, "wipEntityId": ln.wip_entity_id, "woDesc": f"[{ln.prv_no}][{ln.item.code}] {ln.comment}",
        "poNo": ln.po_no, "poDate": _ts(ln.po_at), "poQty": _num(po_qty), "poPrice": _num(price) if ln.po_at else "",
        "poAmount": _num(round(price * po_qty, 2)) if ln.po_at else "", "receivingQty": _num(ln.received_qty),
        "receivingDate": _ts(ln.received_on), "deliveryConfirmDate": _ts(ln.delivery_on),
        "poCancelFlag": "Y" if ln.case.cancel else "N", "inventoryItemId": ln.item.inv_id, "organizationId": ln.item.org,
        "reasonDesc": "R001", "equipmentGroup": "MTL", "partsUseTypeCode": "N001", "tentativeFlag": "N",
    }


def _app_prv_values(req: PurchaseRequest) -> dict[str, str]:
    """A PRV the app saved in the simulator: no PO yet, its own WO."""
    return {
        "prvNo": req.prv_no, "confirmFlag": req.confirm_flag or "Y", "prvStatus": req.prv_status,
        "prvStatusCode": "QP007", "item": req.item_id or "", "requestQty": _num(req.request_qty),
        "reviewItemQty": _num(req.request_qty), "unitPrice": _num(req.unit_price), "reqAmount": _num(req.req_amount),
        "requestorId": req.requestor_id or "", "requestorName": req.requestor_name or "",
        "requestDate": _ts(req.created_at), "workOrder": f"WO-{req.prv_no}", "inventoryItemId": req.inventory_item_id or "",
        "organizationId": req.organization_id, "poCancelFlag": "N", "tentativeFlag": "N",
    }


def _emergency_values(ln: SampleLine) -> dict[str, str]:
    return {
        "emrgPoType": "EMERGENCY PO", "wipEntityName": ln.wo_no, "wipEntityId": ln.wip_entity_id,
        "poRequestNo": ln.po_request_no, "poRequestMasterId": ln.wip_entity_id, "item": ln.item.code,
        "itemDescription": ln.description, "requestQty": _num(ln.qty), "poNo": ln.po_no,
        "receivingQty": _num(ln.received_qty), "issueQty": _num(ln.issued_qty), "issueFlag": "Y" if ln.issued_qty else "N",
        "requestedDate": _ts(ln.request_at), "requestor": ln.requestor[1], "requestorDepartment": ln.team[1],
        "budgetDept": ln.budget[1], "supplierName": ln.item.supplier, "maker": ln.item.maker,
        "itemCategory": ln.item.catalog_group, "inventoryItemId": ln.item.inv_id, "prvNo": ln.prv_no,
        "filePrvNo": ln.prv_no, "poCancelFlag": "Y" if ln.case.cancel else "N", "reqPoChgFlag": "N",
    }


def _issue_values(ln: SampleLine) -> dict[str, str]:
    price = ln.issue_price
    return {
        "partNo": ln.item.code, "itemDesc": ln.description, "issueQty": _num(ln.issued_qty), "transactionType": "Issue",
        "unitPrice": _num(price), "amount": _num(round(price * ln.issued_qty, 2)), "emNo": ln.em_no,
        "issueDate": _ts(ln.issued_on), "requestorName": ln.requestor[1], "requestorTeam": ln.team[1], "wo": ln.wo_no,
        "woType": "PM-CBM-EM", "problemContent": "Fail", "categoryCode": "Parts Fail",
        "catalogGroup": ln.item.catalog_group, "model": ln.item.model, "maker": ln.item.maker,
        "woBudgetDeptCode": ln.budget[0], "woBudgetDeptName": ln.budget[1], "emBudgetDeptCode": ln.budget[0],
        "emBudgetDeptName": ln.budget[1], "poNo": ln.po_no, "poReceivingDate": _ts(ln.received_on),
        "transactionId": f"8{ln.wip_entity_id}", "subInventoryCode": f"B-C-{ln.team[0]}",
        "partsUseTypeCode": "Invidual Management", "woDesc": f"Sample issue for {ln.wo_no}: {ln.comment}",
    }


# --- handlers ---------------------------------------------------------------------------------


async def _prv_rows(request: NexacroRequest, repo: SimulationRepository, api_id: str, dataset: str) -> NexacroResponse | None:
    span = _range(request, "ds_search", "requestFrmDate", "requestToDate")
    if span is None:
        return None
    org = request.get_param("_ems_organizationId", "20001")
    lines = [ln for ln in await _requested_between(repo, org, span) if ln.case.source != EMERGENCY]
    start, end = datetime.combine(span[0], datetime.min.time()), datetime.combine(span[1], datetime.max.time())
    saved = await repo.purchase_requests_between(org, start, end)
    values = [*_captured_between(api_id, dataset, "requestDate", span), *map(_prv_values, lines), *map(_app_prv_values, saved)]
    cols = fixture_cols(api_id, dataset)
    return _answer(dataset, cols, _rows(cols, values))


async def buy_review_list(request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition) -> NexacroResponse | None:
    """Buy-review list (spare_parts.buy_review.list) of the request dates: one row per PRV."""
    return await _prv_rows(request, repo, "spare_parts.buy_review.list", "ds_list")


async def prv_detail_list(request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition) -> NexacroResponse | None:
    """PRV detail export (spare_parts.prv_detail.list) of the request dates: one row per WO line."""
    return await _prv_rows(request, repo, "spare_parts.prv_detail.list", "ds_prvNoInfo")


async def emergency_po_list(request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition) -> NexacroResponse | None:
    """Emergency POs (spare_parts.emergency_po.list) of the request dates; most have no PRV."""
    span = _range(request, "ds_search", "requestFrmDate", "requestToDate")
    if span is None:
        return None
    org = request.get_param("_ems_organizationId", "20001")
    lines = [ln for ln in await _requested_between(repo, org, span) if ln.case.source == EMERGENCY]
    api_id, dataset = "spare_parts.emergency_po.list", "ds_result"
    values = [*_captured_between(api_id, dataset, "requestedDate", span), *map(_emergency_values, lines)]
    cols = fixture_cols(api_id, dataset)
    return _answer(dataset, cols, _rows(cols, values))


async def issue_history_list(request: NexacroRequest, repo: SimulationRepository, api_def: ApiDefinition) -> NexacroResponse | None:
    """Issues (spare_parts.issue_history.list) of the issue dates, priced at the actual PO price."""
    span = _range(request, "ds_Search", "fromValue", "toValue")
    if span is None:
        return None
    org = request.get_param("_ems_organizationId", "20001")
    back = span[0].replace(day=1)
    for _ in range(ISSUE_LOOKBACK_MONTHS):
        back = (back - timedelta(days=1)).replace(day=1)
    lines = [ln for ln in await _lines(repo, org, months_in(back, span[1])) if ln.issued_on and span[0] <= ln.issued_on <= span[1]]
    api_id, dataset = "spare_parts.issue_history.list", "ds_List"
    values = [*_captured_between(api_id, dataset, "issueDate", span), *map(_issue_values, lines)]
    cols = fixture_cols(api_id, dataset)
    return _answer(dataset, cols, _rows(cols, values))
