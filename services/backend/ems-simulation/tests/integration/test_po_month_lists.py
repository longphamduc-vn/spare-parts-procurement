"""The monthly PO, emergency PO and issue lists answer sample lines of the requested dates."""

from datetime import date

import pytest
from httpx import AsyncClient

from ems_sim.engine.handlers import po_lists
from ems_sim.parser.request_parser import NexacroParser

TODAY = date(2026, 12, 15)
PARAMS = """<Parameters>
    <Parameter id="_ems_userId">600001</Parameter>
    <Parameter id="_ems_organizationId">20001</Parameter>
    <Parameter id="_ems_language">EN</Parameter>
  </Parameters>"""


@pytest.fixture(autouse=True)
def fixed_today(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(po_lists, "_today", lambda: TODAY)


#: The datasets the EMS screens send empty beside the search row.
EMPTY = {
    "ds_ItemInfo": ("item", "itemDesc", "inventoryItemId", "remark"),
    "ds_PoRvNo": ("reviewRequestNo",),
}


def _columns(cols: tuple[str, ...] | dict[str, str]) -> str:
    return "".join(f'<Column id="{c}" type="STRING" size="256"/>' for c in cols)


def _body(dataset: str, search: dict[str, str]) -> str:
    row = "".join(f'<Col id="{c}">{v}</Col>' for c, v in search.items())
    others = "".join(f'<Dataset id="{n}"><ColumnInfo>{_columns(c)}</ColumnInfo><Rows/></Dataset>' for n, c in EMPTY.items())
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  {PARAMS}
  <Dataset id="{dataset}"><ColumnInfo>{_columns(search)}</ColumnInfo><Rows><Row>{row}</Row></Rows></Dataset>
  {others}
</Root>"""


async def _rows(client: AsyncClient, path: str, dataset: str, search: dict[str, str], out: str) -> list[dict[str, str]]:
    res = await client.post(path, content=_body(dataset, search), headers={"Content-Type": "text/xml"})
    assert res.status_code == 200, res.text
    return NexacroParser.parse_xml(res.text).datasets[out].to_dict_list()


def _month(start: str, end: str) -> dict[str, str]:
    return {"organizationId": "20001", "requestFrmDate": start, "requestToDate": end, "itemYn": "N"}


async def _prv_detail(client: AsyncClient, start: str, end: str) -> list[dict[str, str]]:
    return await _rows(client, "/ems/spare_parts/prv_detail/list.do", "ds_search", _month(start, end), "ds_prvNoInfo")


async def test_a_month_holds_every_case_of_the_tracking(client: AsyncClient) -> None:
    rows = [r for r in await _prv_detail(client, "20261101", "20261130") if r["workOrder"].startswith("WO-S")]
    assert len(rows) == 15
    statuses = {r["prvStatus"] for r in rows}
    assert {"Confirm PO Review", "PO(Remained)", "Receiving Completed", "PO Cancel", "Rejected"} <= statuses
    assert any(r["budgetDept"] == "" for r in rows)
    assert any(len(r["itemDesc"]) > 300 for r in rows)
    assert any(r["poCancelFlag"] == "Y" and r["receivingQty"] == r["poQty"] for r in rows)
    assert all("20261101" <= r["requestDate"][:8] <= "20261130" for r in rows)
    # The same month always gives the same lines.
    again = [r for r in await _prv_detail(client, "20261101", "20261130") if r["workOrder"].startswith("WO-S")]
    assert [r["workOrder"] for r in again] == [r["workOrder"] for r in rows]


async def test_no_date_lies_after_today(client: AsyncClient) -> None:
    rows = await _prv_detail(client, "20261201", "20261231")
    # Only the generated lines follow the pinned day; PRVs created in the database carry the real clock.
    for r in (r for r in rows if r["workOrder"].startswith("WO-S")):
        for col in ("requestDate", "poDate", "receivingDate"):
            assert r[col][:8] <= TODAY.strftime("%Y%m%d")


async def test_months_older_than_a_year_hold_no_sample_line(client: AsyncClient) -> None:
    rows = await _prv_detail(client, "20151201", "20151231")
    assert not [r for r in rows if r["workOrder"].startswith("WO-S")]


async def test_buy_review_lists_the_prvs_of_the_detail(client: AsyncClient) -> None:
    detail = {r["prvNo"] for r in await _prv_detail(client, "20261001", "20261031") if r["workOrder"].startswith("WO-S")}
    listed = await _rows(client, "/ems/spare_parts/buy_review/list.do", "ds_search", _month("20261001", "20261031"), "ds_list")
    assert detail <= {r["prvNo"] for r in listed}


async def test_emergency_pos_mostly_have_no_prv(client: AsyncClient) -> None:
    rows = await _rows(client, "/ems/spare_parts/emergency_po/list.do", "ds_search", _month("20261001", "20261031"), "ds_result")
    sample = [r for r in rows if r["wipEntityName"].startswith("WO-S")]
    assert len(sample) == 3
    assert sum(1 for r in sample if not r["prvNo"]) == 2
    assert all(r["emrgPoType"] == "EMERGENCY PO" for r in sample)


async def test_issues_carry_the_actual_price_of_their_po(client: AsyncClient) -> None:
    po_prices = {r["poNo"]: float(r["poPrice"]) for r in await _prv_detail(client, "20260801", "20261031") if r["poNo"]}
    search = {"organizationId": "20001", "itemCond": "N", "fromValue": "20260801", "toValue": "20261130"}
    issues = [r for r in await _rows(client, "/ems/spare_parts/issue_history/list.do", "ds_Search", search, "ds_List")
              if r["wo"].startswith("WO-S")]
    priced = [r for r in issues if r["poNo"] in po_prices]
    assert priced
    assert all(float(r["unitPrice"]) < po_prices[r["poNo"]] for r in priced)
    assert all("20260801" <= r["issueDate"][:8] <= "20261130" for r in issues)


async def test_a_request_without_dates_answers_the_fixture(client: AsyncClient) -> None:
    rows = await _rows(client, "/ems/spare_parts/emergency_po/list.do", "ds_search", {"organizationId": "20001"}, "ds_result")
    assert len(rows) == 1
