"""stock_management.target_stock.get_priv_flag: the light call the EMS target-stock screen makes first; workflows use it as a session check."""

import pytest
from httpx import AsyncClient

from ems_sim.parser.request_parser import NexacroParser

PAYLOAD = """<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  <Parameters>
    <Parameter id="_ems_userId">600001</Parameter>
    <Parameter id="_ems_organizationId">20001</Parameter>
    <Parameter id="_ems_language">EN</Parameter>
  </Parameters>
  <Dataset id="ds_search">
    <ColumnInfo>
      <Column id="organizationId" type="STRING" size="256"/>
      <Column id="userId" type="STRING" size="256"/>
      <Column id="itemYn" type="STRING" size="256"/>
      <Column id="accelerationFlag" type="STRING" size="256"/>
    </ColumnInfo>
    <Rows><Row><Col id="organizationId">20001</Col><Col id="userId">600001</Col><Col id="itemYn">N</Col><Col id="accelerationFlag">Y</Col></Row></Rows>
  </Dataset>
</Root>"""


@pytest.mark.asyncio
async def test_get_sp_priv_flag(client: AsyncClient) -> None:
    response = await client.post(
        "/ems/stock_management/target_stock/get_priv_flag.do",
        content=PAYLOAD,
        headers={"Content-Type": "application/xml", "Accept": "application/xml"},
    )
    assert response.status_code == 200, response.text
    parsed = NexacroParser.parse_xml(response.text)
    assert parsed.params.get("errorCode") == "1"
    assert "ds_result" in parsed.datasets
    assert '<Column id="xResult"' in response.text
    assert '<Col id="xResult">N</Col>' in response.text
