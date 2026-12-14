"""Employee directory (common.popup.retrieve_employee): ops-workflow syncs people from here."""

from httpx import AsyncClient

from ems_sim.parser.request_parser import NexacroParser

URL = "/ems/common/popup/retrieve_employee.do"


def payload(**search: str) -> str:
    cols = ["employeeNo", "employeeName", "emailAddress", "departmentDesc", "departmentCode",
            "organizationId", "enabledFlag"]
    row = {"organizationId": "20001", "enabledFlag": "Y", **search}
    info = "".join(f'<Column id="{c}" type="STRING" size="256"/>' for c in cols)
    values = "".join(f'<Col id="{c}">{row.get(c, "")}</Col>' for c in cols)
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  <Parameters>
    <Parameter id="_ems_userId">600001</Parameter>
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


async def test_lists_the_directory_fixture(client: AsyncClient) -> None:
    rows = await _rows(client)
    assert len(rows) == 16  # 15 people + ops_user (the login of the simulated SSO)
    by_no = {r["employeeNo"]: r for r in rows}
    assert by_no["VH900003"]["titleName"] == "Part Leader"
    assert by_no["VH900011"]["titleName"] == "Team Leader"
    assert by_no["VH900014"]["userId"] == "900014"
    assert by_no["VH900014"]["emailAddress"] == "havanson@example.com"
    assert by_no["VH900014"]["department"] == "SITE-A Assy Technology PE/PF Unit B2"
    assert by_no["VH900014"]["departmentCode"] == "62328"


async def test_departments_match_the_owing_department_fixture(client: AsyncClient) -> None:
    from ems_sim.engine.handlers.popup import _fixture_rows

    known = {(d["departmentCode"], d["description"])
             for d in _fixture_rows("common.popup.retrieve_owing_department")}
    for r in await _rows(client):
        assert (r["departmentCode"], r["department"]) in known, r["employeeNo"]


async def test_filters_by_name_and_department(client: AsyncClient) -> None:
    rows = await _rows(client, employeeName="Thi Nga")
    assert [r["employeeNo"] for r in rows] == ["VH900011"]
    part = await _rows(client, departmentDesc="SITE-A Assy Technology PE/PF Part")
    assert len(part) == 11
    team = await _rows(client, departmentCode="62074")
    assert {r["employeeNo"] for r in team} == {"VH900011", "VH900012", "VH900013"}
    email = await _rows(client, emailAddress="havanson")
    assert [r["employeeNo"] for r in email] == ["VH900014"]
    assert await _rows(client, departmentDesc="No Such Department") == []
