"""price-by-site spare_parts.po_price_by_site.list: purchase unit price by site (the simulator's items; columns of a real reply)."""

from httpx import AsyncClient

from ems_sim.parser.request_parser import NexacroParser

URL = "/ems/spare_parts/po_price_by_site/list.do"

PAYLOAD = """<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  <Parameters><Parameter id="_ems_userId">658359</Parameter>
    <Parameter id="_ems_organizationId">20001</Parameter>
    <Parameter id="_ems_language">EN</Parameter></Parameters>
  <Dataset id="ds_search"><ColumnInfo><Column id="organizationId" type="STRING" size="256"/>
    <Column id="userId" type="STRING" size="256"/><Column id="responsibilityId" type="STRING" size="256"/>
    <Column id="itemType" type="STRING" size="256"/><Column id="itemYn" type="STRING" size="256"/>
    </ColumnInfo><Rows><Row><Col id="organizationId">20001</Col><Col id="userId">658359</Col>
    <Col id="responsibilityId">69966</Col><Col id="itemType">Q</Col><Col id="itemYn">Y</Col></Row></Rows>
  </Dataset>
  <Dataset id="ds_item"><ColumnInfo><Column id="item" type="STRING" size="256"/></ColumnInfo>
    <Rows><Row><Col id="item">QDAE70594</Col></Row></Rows></Dataset>
</Root>"""


async def test_returns_usd_price_of_own_site_and_other_sites(client: AsyncClient) -> None:
    payload = PAYLOAD.replace("QDAE70594", "QCAC06726")  # a seeded item (captured price 115.2)
    res = await client.post(URL, content=payload, headers={"Content-Type": "text/xml"})
    assert res.status_code == 200, res.text
    rows = NexacroParser.parse_xml(res.text).datasets["ds_list"].to_dict_list()
    assert [r["item"] for r in rows] == ["QCAC06726"]
    row = rows[0]
    assert row["usdConOrgPrice"] == row["usdS05"] == "115.2"
    others = {s: float(row[f"usd{s}"]) for s in ("S01", "S02", "S03", "S04", "S06") if row[f"usd{s}"]}
    if others:
        site = min(others, key=others.get)
        assert row["lowestUnitPriceOrgCode"] == site
        assert float(row["lowestUnitPrice"]) == others[site]
        gap = (others[site] - 115.2) / 115.2 * 100
        assert abs(float(row["unitPriceGap"]) - gap) < 0.01


async def test_unknown_code_gives_no_row(client: AsyncClient) -> None:
    res = await client.post(URL, content=PAYLOAD, headers={"Content-Type": "text/xml"})
    assert NexacroParser.parse_xml(res.text).datasets["ds_list"].rows == []
