"""Owning department directory (common.popup.retrieve_owing_department): filtering by code and name."""

from pathlib import Path

from httpx import AsyncClient

from ems_sim.parser.request_parser import NexacroParser

URL = "/ems/common/popup/retrieve_owing_department.do"


def payload(**search: str) -> str:
    cols = ["owningDepartment", "owningDepartmentDesc", "organizationId", "enabledFlag"]
    row = {"organizationId": "20001", "enabledFlag": "Y", **search}
    info = "".join(f'<Column id="{c}" type="STRING" size="256"/>' for c in cols)
    values = "".join(f'<Col id="{c}">{row.get(c, "")}</Col>' for c in cols)
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  <Parameters>
    <Parameter id="_ems_userId">658359</Parameter>
    <Parameter id="_ems_organizationId">20001</Parameter>
    <Parameter id="_ems_language">EN</Parameter>
  </Parameters>
  <Dataset id="ds_Search"><ColumnInfo>{info}</ColumnInfo><Rows><Row>{values}</Row></Rows></Dataset>
</Root>"""


async def _rows(client: AsyncClient, **search: str) -> list[dict[str, object]]:
    res = await client.post(URL, content=payload(**search), headers={"Content-Type": "text/xml"})
    assert res.status_code == 200, res.text
    parsed = NexacroParser.parse_xml(res.text)
    assert parsed.params.get("errorCode") == "1"
    return parsed.datasets["ds_List"].to_dict_list()


async def test_filters_by_department_code(client: AsyncClient) -> None:
    rows = await _rows(client, owningDepartment="62074")
    assert len(rows) == 1
    assert rows[0]["departmentCode"] == "62074"
    assert rows[0]["departmentId"] == "2602018"
    assert rows[0]["description"] == "Assembly Technology Team 2"
    assert rows[0]["budgetDeptCode"] == "62074"
    assert rows[0]["budgetDeptDesc"] == "ORG.Assembly Technology Team 2"


async def test_filters_by_department_description(client: AsyncClient) -> None:
    rows = await _rows(client, owningDepartmentDesc="SITE-A Assy Technology")
    codes = {r["departmentCode"] for r in rows}
    assert len(codes) == 14
    assert "62763" in codes
    assert "62328" in codes
    assert await _rows(client, owningDepartmentDesc="No Such Department") == []


# The real EMS response (docs/api-catalog): the simulator answers the same.
SAMPLE = (Path(__file__).resolve().parents[5] / "docs" / "api-catalog" / "04-master-data-and-lookups"
          / "samples" / "common.popup.retrieve_owing_department.response.xml")


async def test_answers_like_the_captured_ems_sample(client: AsyncClient) -> None:
    sample = NexacroParser.parse_xml(SAMPLE.read_text(encoding="utf-8"))
    expected = sample.datasets["ds_List"].to_dict_list()
    assert await _rows(client, owningDepartment="62014") == expected
