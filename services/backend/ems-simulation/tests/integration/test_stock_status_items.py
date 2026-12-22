"""Item list (spare_parts.stock_status.search): Q-codes in ds_ItemInfo, description, category."""

from httpx import AsyncClient

from ems_sim.parser.request_parser import NexacroParser

URL = "/ems/spare_parts/stock_status/search.do"


def payload(codes: list[str], item_desc: str = "", category: str = "") -> str:
    items = "".join(f'<Row><Col id="item">{c}</Col><Col id="itemDesc"/><Col id="inventoryItemId"/>'
                    f'<Col id="remark"/></Row>' for c in codes)
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  <Parameters><Parameter id="_ems_userId">658359</Parameter>
    <Parameter id="_ems_organizationId">20001</Parameter></Parameters>
  <Dataset id="ds_search"><ColumnInfo><Column id="organizationId" type="STRING" size="256"/>
    <Column id="itemDesc" type="STRING" size="256"/><Column id="itemCategory" type="STRING" size="256"/>
    </ColumnInfo><Rows><Row><Col id="organizationId">20001</Col><Col id="itemDesc">{item_desc}</Col>
    <Col id="itemCategory">{category}</Col></Row></Rows></Dataset>
  <Dataset id="ds_ItemInfo"><ColumnInfo><Column id="item" type="STRING" size="256"/>
    <Column id="itemDesc" type="STRING" size="256"/><Column id="inventoryItemId" type="STRING" size="256"/>
    <Column id="remark" type="STRING" size="256"/></ColumnInfo><Rows>{items}</Rows></Dataset>
</Root>"""


async def _rows(client: AsyncClient, *args: object, **kw: str) -> list[dict[str, object]]:
    res = await client.post(URL, content=payload(*args, **kw), headers={"Content-Type": "text/xml"})  # type: ignore[arg-type]
    assert res.status_code == 200, res.text
    return NexacroParser.parse_xml(res.text).datasets["ds_result"].to_dict_list()


async def test_listed_qcodes_only(client: AsyncClient) -> None:
    rows = await _rows(client, ["qcac06726", "QZZZ77777"])
    assert [r["itemName"] for r in rows] == ["QCAC06726"]
    assert rows[0]["catalogGroupName"] == "Q4.Hose/Tube"
    assert rows[0]["maker"] == "MAKER-03"
    assert rows[0]["model"] == "TU0604BU3-100"


async def test_by_category_and_description(client: AsyncClient) -> None:
    rows = await _rows(client, [], category="QCAC0501")
    assert rows and {r["catalogGroupName"] for r in rows} == {"Q4.Hose/Tube"}
    rows = await _rows(client, [], item_desc="TU0604BU3")
    assert "QCAC06726" in [r["itemName"] for r in rows]


def payload_stock(category: str = "", model: str = "", stock_flag: str = "") -> str:
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  <Parameters><Parameter id="_ems_userId">658359</Parameter>
    <Parameter id="_ems_organizationId">20001</Parameter></Parameters>
  <Dataset id="ds_search"><ColumnInfo><Column id="organizationId" type="STRING" size="256"/>
    <Column id="itemCategory" type="STRING" size="256"/><Column id="model" type="STRING" size="256"/>
    <Column id="stockFlag" type="STRING" size="256"/></ColumnInfo><Rows><Row>
    <Col id="organizationId">20001</Col><Col id="itemCategory">{category}</Col>
    <Col id="model">{model}</Col><Col id="stockFlag">{stock_flag}</Col></Row></Rows></Dataset>
  <Dataset id="ds_ItemInfo"><ColumnInfo><Column id="item" type="STRING" size="256"/>
    <Column id="itemDesc" type="STRING" size="256"/><Column id="inventoryItemId" type="STRING" size="256"/>
    <Column id="remark" type="STRING" size="256"/></ColumnInfo><Rows/></Dataset>
</Root>"""


async def test_by_model_and_stock_flag(client: AsyncClient) -> None:
    res = await client.post(URL, content=payload_stock(model="tu0604bu3"), headers={"Content-Type": "text/xml"})
    assert res.status_code == 200, res.text
    rows = NexacroParser.parse_xml(res.text).datasets["ds_result"].to_dict_list()
    assert "QCAC06726" in [r["itemName"] for r in rows]

    res2 = await client.post(URL, content=payload_stock(category="QCAC0501", stock_flag="Y"), headers={"Content-Type": "text/xml"})
    assert res2.status_code == 200, res2.text
    rows2 = NexacroParser.parse_xml(res2.text).datasets["ds_result"].to_dict_list()
    assert all(float(str(r["onhandQuantity"] or 0)) > 0 for r in rows2)
