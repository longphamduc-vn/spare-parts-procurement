"""PRV detail list and issue history answer from their fixtures."""

from httpx import AsyncClient

from ems_sim.parser.request_parser import NexacroParser

PARAMS = """<Parameters>
    <Parameter id="_ems_userId">600001</Parameter>
    <Parameter id="_ems_organizationId">20001</Parameter>
    <Parameter id="_ems_language">EN</Parameter>
  </Parameters>"""


ITEM_INFO = ("item", "itemDesc", "inventoryItemId", "remark")


def _columns(cols: tuple[str, ...] | dict[str, str]) -> str:
    return "".join(f'<Column id="{c}" type="STRING" size="256"/>' for c in cols)


def _payload(dataset: str, cols: dict[str, str], empty: dict[str, tuple[str, ...]]) -> str:
    """One search row in ``dataset``; the screen's other datasets go empty, as the EMS screen sends them."""
    info = _columns(cols)
    row = "".join(f'<Col id="{c}">{v}</Col>' for c, v in cols.items())
    others = "".join(
        f'<Dataset id="{name}"><ColumnInfo>{_columns(c)}</ColumnInfo><Rows/></Dataset>' for name, c in empty.items()
    )
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  {PARAMS}
  <Dataset id="{dataset}"><ColumnInfo>{info}</ColumnInfo><Rows><Row>{row}</Row></Rows></Dataset>
  {others}
</Root>"""


async def _post(client: AsyncClient, path: str, body: str) -> dict[str, list[dict[str, str]]]:
    res = await client.post(path, content=body, headers={"Content-Type": "text/xml"})
    assert res.status_code == 200, res.text
    parsed = NexacroParser.parse_xml(res.text)
    assert parsed.params.get("errorCode") == "1"
    return {name: ds.to_dict_list() for name, ds in parsed.datasets.items()}


async def test_prv_detail_list_returns_po_and_vendor(client: AsyncClient) -> None:
    body = _payload(
        "ds_search",
        {"requestFrmDate": "20260101", "requestToDate": "20260105", "excelExportFlag": "Y", "type": "REV_CONFIRM_Q"},
        {"ds_ItemInfo": ITEM_INFO, "ds_PoRvNo": ("reviewRequestNo",)},
    )
    rows = (await _post(client, "/ems/spare_parts/prv_detail/list.do", body))["ds_prvNoInfo"]
    # The captured rows of those dates; sample lines may sit beside them (test_po_month_lists).
    rows = [r for r in rows if not r["workOrder"].startswith("WO-S")]
    assert len(rows) == 3
    first = rows[0]
    assert first["prvNo"].startswith("Q")
    assert first["vendorName"].startswith("VENDOR-")
    assert first["poNo"] and first["budgetDept"] and first["reasonDesc"]


async def test_issue_history_list_returns_issues_with_budget_and_reason(client: AsyncClient) -> None:
    body = _payload(
        "ds_Search",
        {"organizationId": "20001", "itemCond": "N", "fromValue": "20260101", "toValue": "20260102"},
        {"ds_ItemInfo": ITEM_INFO},
    )
    rows = [r for r in (await _post(client, "/ems/spare_parts/issue_history/list.do", body))["ds_List"] if not r["wo"].startswith("WO-S")]
    assert len(rows) >= 5
    for row in rows:
        assert row["partNo"] and row["issueQty"] and row["transactionId"]
        assert row["requestorName"].startswith("Employee ")
        assert row["woBudgetDeptCode"]
    assert any("Lý do" in row["woDesc"] for row in rows)
