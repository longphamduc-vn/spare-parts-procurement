"""Integration tests for newly added data-retrieval endpoints from the captured chain."""

from httpx import AsyncClient

from ems_sim.parser.request_parser import NexacroParser


async def test_ret_factory_list_returns_factories(client: AsyncClient) -> None:
    payload = """<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  <Parameters>
    <Parameter id="_ems_userId"/>
    <Parameter id="_ems_organizationId"/>
    <Parameter id="_ems_language"/>
  </Parameters>
</Root>"""
    res = await client.post(
        "/ems/work_orders/factory/list.do",
        content=payload,
        headers={"Content-Type": "text/xml"},
    )
    assert res.status_code == 200, res.text
    parsed = NexacroParser.parse_xml(res.text)
    assert parsed.params.get("errorCode") == "1"
    rows = parsed.datasets["ds_cbo_factory"].to_dict_list()
    assert len(rows) == 5
    assert any(r["comCode"] == "F3" and r["organizationCode"] == "S01" for r in rows)


async def test_ret_auth_emergency_po_returns_flag(client: AsyncClient) -> None:
    payload = """<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  <Parameters>
    <Parameter id="_ems_userId">658359</Parameter>
    <Parameter id="_ems_organizationId">20001</Parameter>
    <Parameter id="_ems_language">EN</Parameter>
  </Parameters>
</Root>"""
    res = await client.post(
        "/ems/spare_parts/auth/emergency_po.do",
        content=payload,
        headers={"Content-Type": "text/xml"},
    )
    assert res.status_code == 200, res.text
    parsed = NexacroParser.parse_xml(res.text)
    assert parsed.params.get("errorCode") == "1"
    rows = parsed.datasets["ds_rtn"].to_dict_list()
    assert rows == [{"emPoInterlock": "N"}]


async def test_retrieve_category_code_lists_and_filters(client: AsyncClient) -> None:
    payload = """<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  <Parameters>
    <Parameter id="_ems_userId">658359</Parameter>
    <Parameter id="_ems_organizationId">20001</Parameter>
    <Parameter id="_ems_language">EN</Parameter>
  </Parameters>
  <Dataset id="ds_Search">
    <ColumnInfo>
      <Column id="itemCategory" type="STRING" size="256"/>
      <Column id="itemCategoryDesc" type="STRING" size="256"/>
      <Column id="catalogGroupId" type="STRING" size="256"/>
    </ColumnInfo>
    <Rows>
      <Row>
        <Col id="itemCategory">QCAB0202</Col>
        <Col id="itemCategoryDesc"/>
        <Col id="catalogGroupId"/>
      </Row>
    </Rows>
  </Dataset>
</Root>"""
    res = await client.post(
        "/ems/common/popup/retrieve_category_code.do",
        content=payload,
        headers={"Content-Type": "text/xml"},
    )
    assert res.status_code == 200, res.text
    parsed = NexacroParser.parse_xml(res.text)
    assert parsed.params.get("errorCode") == "1"
    rows = parsed.datasets["ds_List"].to_dict_list()
    assert rows == [{
        "uniqueNo": "032",
        "code": "QCAB0202",
        "description": "Q4.Timing Belt",
        "catalogGroupId": "464",
        "chkFlag": "",
    }]
