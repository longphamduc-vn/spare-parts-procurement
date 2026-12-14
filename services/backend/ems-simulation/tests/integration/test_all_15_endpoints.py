"""Integration test executing all 12 registered Nexacro EMS data retrieval endpoints using XML wire format."""

import pytest
from httpx import AsyncClient

from ems_sim.parser.request_parser import NexacroParser

ALL_DATA_ENDPOINTS = [
    # Spare parts & inventory
    "/ems/spare_parts/stock_status/search.do",
    "/ems/spare_parts/estimate_request/list.do",
    "/ems/spare_parts/item_detail/retrieve.do",
    # Stock management
    "/ems/stock_management/target_stock/search.do",
    "/ems/stock_management/target_stock/detail_search.do",
    # Purchasing & popups
    "/ems/purchasing/item_po_status/list.do",
    "/ems/purchasing/item/popup_retrieve.do",
    # Work orders
    "/ems/work_orders/master/ret_init.do",
    "/ems/work_orders/materials/save_init.do",
    "/ems/work_orders/wip_entity/retrieve.do",
    "/ems/work_orders/status_history/retrieve.do",
    # Common data
    "/ems/common/code/list.do",
]

SAMPLE_XML_PAYLOAD = """<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
    <Parameters>
        <Parameter id="_ems_userId" type="string">600001</Parameter>
        <Parameter id="_ems_organizationId" type="string">20001</Parameter>
        <Parameter id="_ems_language" type="string">EN</Parameter>
        <Parameter id="statementName" type="string">COM_CODE_LIST</Parameter>
        <Parameter id="comboCnt" type="string">1</Parameter>
    </Parameters>
    <Dataset id="ds_search">
        <ColumnInfo>
            <Column id="organizationId" type="STRING" size="256"/>
            <Column id="item" type="STRING" size="256"/>
            <Column id="optimizeFlag" type="STRING" size="256"/>
        </ColumnInfo>
        <Rows>
            <Row>
                <Col id="organizationId">20001</Col>
                <Col id="item">QDAB76216</Col>
                <Col id="optimizeFlag">Y</Col>
            </Row>
        </Rows>
    </Dataset>
    <Dataset id="ds_Search">
        <ColumnInfo>
            <Column id="organizationId" type="STRING" size="256"/>
            <Column id="item" type="STRING" size="256"/>
            <Column id="itemDesc" type="STRING" size="256"/>
        </ColumnInfo>
        <Rows>
            <Row>
                <Col id="organizationId">20001</Col>
                <Col id="item">QCAB07457</Col>
                <Col id="itemDesc">LM Guide</Col>
            </Row>
        </Rows>
    </Dataset>
    <Dataset id="ds_ItemInfo">
        <ColumnInfo>
            <Column id="item" type="STRING" size="256"/>
            <Column id="itemDesc" type="STRING" size="256"/>
            <Column id="inventoryItemId" type="STRING" size="256"/>
            <Column id="remark" type="STRING" size="256"/>
        </ColumnInfo>
        <Rows>
            <Row>
                <Col id="item">QCAB07457</Col>
                <Col id="itemDesc"></Col>
                <Col id="inventoryItemId">387152</Col>
                <Col id="remark"></Col>
            </Row>
        </Rows>
    </Dataset>
    <Dataset id="ds_Input">
        <ColumnInfo>
            <Column id="organizationId" type="STRING" size="256"/>
            <Column id="inventoryItemId" type="STRING" size="256"/>
            <Column id="userId" type="STRING" size="256"/>
            <Column id="item" type="STRING" size="256"/>
        </ColumnInfo>
        <Rows>
            <Row>
                <Col id="organizationId">20001</Col>
                <Col id="inventoryItemId">387152</Col>
                <Col id="userId">600001</Col>
                <Col id="item">QCAB07457</Col>
            </Row>
        </Rows>
    </Dataset>
    <Dataset id="ds_info">
        <ColumnInfo>
            <Column id="wipEntityId" type="STRING" size="256"/>
            <Column id="organizationId" type="STRING" size="256"/>
            <Column id="userId" type="STRING" size="256"/>
        </ColumnInfo>
        <Rows>
            <Row>
                <Col id="wipEntityId">337389615</Col>
                <Col id="organizationId">20001</Col>
                <Col id="userId">600001</Col>
            </Row>
        </Rows>
    </Dataset>
    <Dataset id="ds_input">
        <ColumnInfo>
            <Column id="wipEntityId" type="STRING" size="256"/>
        </ColumnInfo>
        <Rows>
            <Row>
                <Col id="wipEntityId">337389615</Col>
            </Row>
        </Rows>
    </Dataset>
    <Dataset id="ds_input0">
        <ColumnInfo>
            <Column id="organizationId" type="STRING" size="256"/>
            <Column id="item" type="STRING" size="256"/>
        </ColumnInfo>
        <Rows>
            <Row>
                <Col id="organizationId">20001</Col>
                <Col id="item">QCAB07457</Col>
            </Row>
        </Rows>
    </Dataset>
</Root>"""


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ALL_DATA_ENDPOINTS)
async def test_endpoint_returns_valid_nexacro_response(client: AsyncClient, path: str):
    """Verify that every single data retrieval endpoint responds with HTTP 200 and standard Nexacro XML structure."""
    response = await client.post(
        path,
        content=SAMPLE_XML_PAYLOAD,
        headers={"Content-Type": "application/xml", "Accept": "application/xml"},
    )
    assert response.status_code == 200, (
        f"Endpoint {path} returned status {response.status_code}: {response.text}"
    )
    assert "application/xml" in response.headers["content-type"]

    parsed = NexacroParser.parse_xml(response.text)
    assert "errorCode" in parsed.params, f"Response missing 'errorCode' on {path}"
    assert parsed.params.get("errorCode") == "1", (
        f"Expected errorCode='1' on {path}, got {parsed.params}"
    )
    assert "errorMsg" in parsed.params, f"Expected 'errorMsg' param on {path}"


@pytest.mark.asyncio
async def test_unregistered_endpoint_returns_404(client: AsyncClient):
    """Verify that unregistered endpoints return controlled 404 response in XML."""
    response = await client.post(
        "/unknown/unregistered/api.do",
        content="<Root/>",
        headers={"Content-Type": "application/xml"},
    )
    assert response.status_code == 404
    parsed = NexacroParser.parse_xml(response.text)
    assert parsed.params.get("errorCode") == "-404"
