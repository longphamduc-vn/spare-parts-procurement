"""EMS login (common.login.login): procurement-api's test login reads the user profile here."""

from httpx import AsyncClient

from ems_sim.parser.request_parser import NexacroParser

LOGIN = "/ems/common/login/login.do"


def payload(sso_id: str) -> str:
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  <Parameters>
    <Parameter id="ssoId" type="string">{sso_id}</Parameter>
    <Parameter id="userId" type="string"></Parameter>
  </Parameters>
</Root>"""


async def test_login_returns_user_profile(client: AsyncClient) -> None:
    res = await client.post(LOGIN, content=payload("OPS_USER"), headers={"Content-Type": "text/xml"})
    assert res.status_code == 200, res.text
    parsed = NexacroParser.parse_xml(res.text)
    assert parsed.params.get("errorCode") == "1"
    row = parsed.datasets["ds_UserInfo"].to_dict_list()[0]
    assert row["ssoId"] == "ops_user"
    assert row["userId"] == "600001"
    assert row["organizationId"] == "20001"
    # Same person as in the employee directory fixture.
    assert row["employeeNumber"] == "VH900039"
    assert row["departmentCode"] == "62328"


APP_PARAMS = [
    "userId", "employeeNumber", "organizationId", "responsibilityId", "defaultLangMsg",
    "defaultLangUi", "defaultTheme", "defaultFont",
]


async def test_login_with_the_ems_app_body(client: AsyncClient) -> None:
    """The body the EMS Nexacro app sends on start (and procurement-api copies)."""
    empty = "".join(f'<Parameter id="{p}" />' for p in APP_PARAMS)
    body = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Root xmlns="http://www.nexacroplatform.com/platform/dataset"><Parameters>'
        f'<Parameter id="ssoId">ops_user</Parameter>{empty}'
        '<Parameter id="getDefUser">Y</Parameter><Parameter id="getBrowser">Chrome</Parameter>'
        '<Parameter id="_ems_userId" /><Parameter id="_ems_organizationId" />'
        '<Parameter id="_ems_language" /></Parameters></Root>'
    )
    res = await client.post(LOGIN, content=body, headers={"Content-Type": "text/xml"})
    assert res.status_code == 200, res.text
    parsed = NexacroParser.parse_xml(res.text)
    assert parsed.params.get("errorCode") == "1"
    assert parsed.datasets["ds_UserInfo"].to_dict_list()[0]["userId"] == "600001"


async def test_login_unknown_user(client: AsyncClient) -> None:
    res = await client.post(LOGIN, content=payload("nobody"), headers={"Content-Type": "text/xml"})
    parsed = NexacroParser.parse_xml(res.text)
    assert parsed.params.get("errorCode") == "-1"
    assert parsed.datasets["ds_UserInfo"].rows == []
