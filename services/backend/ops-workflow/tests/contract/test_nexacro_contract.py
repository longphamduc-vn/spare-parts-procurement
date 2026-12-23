"""Contract tests for Nexacro Platform connector using real XML fixtures."""

from pathlib import Path

import httpx
import pytest
import respx

from opsflow.connectors.nexacro.codec_xml import deserialize_xml, serialize_xml
from opsflow.connectors.nexacro.connector import NexacroConnector

FIXTURES_DIR = Path(__file__).parent / "fixtures"


@pytest.mark.contract
def test_nexacro_xml_codec_deserialization() -> None:
    list_fixture = (FIXTURES_DIR / "nexacro_list_response.xml").read_text(encoding="utf-8")
    params, datasets = deserialize_xml(list_fixture)

    assert params.get("ErrorCode") == "0"
    assert params.get("ErrorMsg") == "SUCCESS"
    assert "dsList" in datasets
    rows = datasets["dsList"]
    assert len(rows) == 2
    assert rows[0]["EQP_ID"] == "EQP001"
    assert rows[1]["EQP_ID"] == "EQP002"


@pytest.mark.contract
def test_nexacro_xml_codec_serialization() -> None:
    xml_str = serialize_xml(
        parameters={"SITE_CD": "SITE_TEST"},
        datasets={"dsCond": [{"SITE_CD": "SITE_TEST", "USE_YN": "Y"}]},
    )
    assert 'xmlns="http://www.nexacroplatform.com/platform/dataset"' in xml_str
    assert '<Parameter id="SITE_CD" type="string">SITE_TEST</Parameter>' in xml_str
    assert '<Col id="SITE_CD">SITE_TEST</Col>' in xml_str

    # Roundtrip test
    params, datasets = deserialize_xml(xml_str)
    assert params.get("SITE_CD") == "SITE_TEST"
    assert datasets["dsCond"][0]["USE_YN"] == "Y"


@pytest.mark.contract
@pytest.mark.asyncio
@respx.mock
async def test_nexacro_connector_login_and_query() -> None:
    base_url = "https://ems.company.local"
    login_xml = (FIXTURES_DIR / "nexacro_login_response.xml").read_text(encoding="utf-8")
    list_xml = (FIXTURES_DIR / "nexacro_list_response.xml").read_text(encoding="utf-8")

    # Mock login endpoint
    respx.post(f"{base_url}/login.do").respond(
        status_code=200,
        text=login_xml,
        headers={"Set-Cookie": "JSESSIONID=SESS_12345; Path=/; HttpOnly"},
    )

    # Mock query endpoint
    respx.post(f"{base_url}/eqp/selectEqpList.do").respond(
        status_code=200,
        text=list_xml,
    )

    connector = NexacroConnector(
        name="ems",
        base_url=base_url,
        format="xml",
        allowed_services=["/eqp/selectEqpList.do"],
        auth={
            "login_url": "/login.do",
            "username": "ops_user",
            "password": "secret_password",
            "session_ttl": "20m",
        },
    )

    result = await connector.call(
        "/eqp/selectEqpList.do",
        params={"in_datasets": {"dsCond": [{"SITE_CD": "SITE_B"}]}},
    )

    assert result.ok is True
    assert "dsList" in result.data
    assert len(result.data["dsList"]) == 2
    assert connector.session.session_id == "SESS_ABC123XYZ"

    await connector.close()


@pytest.mark.contract
@pytest.mark.asyncio
@respx.mock
async def test_nexacro_in_body_error_detection() -> None:
    base_url = "https://ems.company.local"
    login_xml = (FIXTURES_DIR / "nexacro_login_response.xml").read_text(encoding="utf-8")
    error_xml = (FIXTURES_DIR / "nexacro_error_response.xml").read_text(encoding="utf-8")

    respx.post(f"{base_url}/login.do").respond(status_code=200, text=login_xml)
    # EMS returns HTTP 200 with ErrorCode = -100 in body
    respx.post(f"{base_url}/eqp/selectEqpList.do").respond(status_code=200, text=error_xml)

    connector = NexacroConnector(
        name="ems",
        base_url=base_url,
        allowed_services=["/eqp/selectEqpList.do"],
        auth={"username": "ops_user", "password": "pwd"},
    )

    result = await connector.call("/eqp/selectEqpList.do", params={})

    assert result.ok is False
    assert result.error is not None
    assert result.error.kind == "business"
    assert result.error.code == "-100"
    assert "Database connection failure" in result.error.message

    await connector.close()


@pytest.mark.contract
@pytest.mark.asyncio
@respx.mock
async def test_nexacro_auto_relogin_on_session_expiry() -> None:
    base_url = "https://ems.company.local"
    login_xml = (FIXTURES_DIR / "nexacro_login_response.xml").read_text(encoding="utf-8")
    expired_xml = (FIXTURES_DIR / "nexacro_session_expired_response.xml").read_text(
        encoding="utf-8"
    )
    list_xml = (FIXTURES_DIR / "nexacro_list_response.xml").read_text(encoding="utf-8")

    # Login route
    respx.post(f"{base_url}/login.do").respond(status_code=200, text=login_xml)

    # First query call returns session expired (-9999), second query call returns success
    query_route = respx.post(f"{base_url}/eqp/selectEqpList.do")
    query_route.side_effect = [
        httpx.Response(200, text=expired_xml),
        httpx.Response(200, text=list_xml),
    ]

    connector = NexacroConnector(
        name="ems",
        base_url=base_url,
        allowed_services=["/eqp/selectEqpList.do"],
        auth={"username": "ops_user", "password": "pwd"},
    )

    # First call will auto re-login once and succeed on retry
    result = await connector.call("/eqp/selectEqpList.do", params={})

    assert result.ok is True
    assert "dsList" in result.data
    assert len(result.data["dsList"]) == 2

    await connector.close()


@pytest.mark.contract
@pytest.mark.asyncio
@respx.mock
async def test_nexacro_failed_relogin_keeps_the_auth_error_and_logs_it(
    caplog: pytest.LogCaptureFixture,
) -> None:
    base_url = "https://ems.company.local"
    login_xml = (FIXTURES_DIR / "nexacro_login_response.xml").read_text(encoding="utf-8")
    expired_xml = (FIXTURES_DIR / "nexacro_session_expired_response.xml").read_text(encoding="utf-8")
    respx.post(f"{base_url}/login.do").respond(status_code=200, text=login_xml)
    respx.post(f"{base_url}/eqp/selectEqpList.do").respond(status_code=200, text=expired_xml)
    connector = NexacroConnector(
        name="ems", base_url=base_url, allowed_services=["/eqp/selectEqpList.do"],
        auth={"username": "ops_user", "password": "pwd"},
    )
    first_login = connector._login

    async def login_once(step: str) -> None:
        if step == "relogin":
            raise RuntimeError("EMS down")
        await first_login(step)

    connector._login = login_once  # type: ignore[method-assign]
    try:
        result = await connector.call("/eqp/selectEqpList.do", params={})
    finally:
        await connector.close()

    assert result.ok is False and result.error is not None and result.error.kind == "auth"
    assert "relogin" in caplog.text and "failed" in caplog.text


@pytest.mark.contract
@pytest.mark.asyncio
async def test_nexacro_enforces_allowed_services_whitelist() -> None:
    connector = NexacroConnector(
        name="ems",
        base_url="https://ems.company.local",
        allowed_services=["/eqp/selectEqpList.do"],
    )

    # Calling unlisted service (e.g. dangerous delete) must be rejected immediately
    result = await connector.call("/eqp/deleteEqp.do", params={})

    assert result.ok is False
    assert result.error is not None
    assert result.error.kind == "validation"
    assert result.error.code == "FORBIDDEN_OPERATION"
    assert "not in allowed_services" in result.error.message

    await connector.close()


@pytest.mark.contract
@pytest.mark.asyncio
@respx.mock
async def test_nexacro_existing_session_without_login() -> None:
    """No auth block: the connector never logs in, sends the session cookie header and
    reports an HTML login page as NOT_LOGGED_IN instead of a parse error."""
    base_url = "https://ems.company.local"
    list_xml = (FIXTURES_DIR / "nexacro_list_response.xml").read_text(encoding="utf-8")
    login_route = respx.post(f"{base_url}/login.do")
    ok_route = respx.post(f"{base_url}/eqp/ok.do").respond(status_code=200, text=list_xml)
    respx.post(f"{base_url}/eqp/expired.do").respond(
        status_code=200, text="<!DOCTYPE html><html><head><title>Login</title></head><body>SSO</body></html>"
    )

    connector = NexacroConnector(
        name="ems",
        base_url=base_url,
        allowed_services=["/eqp/ok.do", "/eqp/expired.do"],
        headers={"Cookie": "JSESSIONID=ABC123"},
    )
    ok = await connector.call("/eqp/ok.do", {"params": {}})
    assert ok.ok is True
    assert ok_route.calls.last.request.headers["Cookie"] == "JSESSIONID=ABC123"
    assert login_route.called is False

    expired = await connector.call("/eqp/expired.do", {"params": {}})
    assert expired.ok is False
    assert expired.error is not None
    assert (expired.error.kind, expired.error.code, expired.error.retryable) == ("auth", "NOT_LOGGED_IN", False)
    assert "auth: {type: ems}" in expired.error.message
    await connector.close()


@pytest.mark.contract
def test_nexacro_timeout_comes_from_ems_timeout_seconds(monkeypatch: pytest.MonkeyPatch) -> None:
    """EMS_TIMEOUT_SECONDS sets the wait (default 120 s); a workflow's own timeout wins."""
    monkeypatch.delenv("EMS_TIMEOUT_SECONDS", raising=False)
    assert NexacroConnector(name="ems").timeout == 120.0
    monkeypatch.setenv("EMS_TIMEOUT_SECONDS", "90")
    assert NexacroConnector(name="ems").timeout == 90.0
    assert NexacroConnector(name="ems", timeout=15).timeout == 15.0
    monkeypatch.setenv("EMS_TIMEOUT_SECONDS", "soon")
    assert NexacroConnector(name="ems").timeout == 120.0


@pytest.mark.contract
@pytest.mark.asyncio
@respx.mock
async def test_nexacro_timeout_says_whether_ems_was_reached() -> None:
    """A slow answer and an unreachable EMS give different messages, both naming the wait."""
    base_url = "https://ems.company.local"
    respx.post(f"{base_url}/eqp/slow.do").mock(side_effect=httpx.ReadTimeout("read"))
    respx.post(f"{base_url}/eqp/down.do").mock(side_effect=httpx.ConnectTimeout("connect"))
    connector = NexacroConnector(
        name="ems", base_url=base_url, timeout=45, allowed_services=["/eqp/slow.do", "/eqp/down.do"],
        headers={"Cookie": "JSESSIONID=ABC123"},
    )
    slow = await connector.call("/eqp/slow.do", {"params": {}})
    down = await connector.call("/eqp/down.do", {"params": {}})
    assert slow.error is not None and down.error is not None
    assert (slow.error.code, slow.error.retryable) == ("TIMEOUT", True)
    assert "did not answer within 45 s" in slow.error.message
    assert "Could not connect to EMS within 45 s" in down.error.message
    await connector.close()
