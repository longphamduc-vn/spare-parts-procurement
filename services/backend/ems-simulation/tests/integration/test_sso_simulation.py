"""Simulated SSO: the four steps of packages/ems-auth/src/ems_auth/sso.py, then common.login.login."""

import re

import pytest
from httpx import AsyncClient
from websockets.asyncio.client import connect

from ems_sim.parser.request_parser import NexacroParser
from ems_sim.sso.agent import answer, start_agent
from ems_sim.sso.state import SESSION_COOKIE, SsoState, decode_sso_id, encode_sso_id, sso_state

# ems-auth's default ssoId source (DEFAULT_SSOID_SOURCE).
SSOID_PATTERN = r'addVariable\(\s*"gv_SsoId"\s*,\s*"([0-9A-Fa-f]{16,})"'
AGENT_ASK = "API?args=sso://sso.sim/GETTOKEN?apiroot=/sso&protocol=http"
LOGIN = "/ems/common/login/login.do"


def login_body(sso_id: str) -> str:
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Root xmlns="http://www.nexacroplatform.com/platform/dataset">
  <Parameters><Parameter id="ssoId" type="string">{sso_id}</Parameter></Parameters>
</Root>"""


def test_sso_id_round_trip() -> None:
    encoded = encode_sso_id("ops_user")
    assert re.fullmatch(r"[0-9a-f]{32}", encoded)
    assert decode_sso_id(encoded) == "ops_user"
    assert decode_sso_id(encode_sso_id("test_requestor")) == "test_requestor"
    for not_encoded in ("ops_user", "", "abc", "zz" * 16):
        assert decode_sso_id(not_encoded) is None


def test_tokens_are_single_use_and_end_with_logout() -> None:
    state = SsoState()
    assert answer(AGENT_ASK, state) == "LOGOUT"
    state.login("ops_user")
    token = answer(AGENT_ASK, state)
    assert token not in ("", "LOGOUT")
    session_id = state.exchange(token)
    assert session_id and state.user_of(session_id) == "ops_user"
    assert state.exchange(token) is None  # used once
    state.logout()
    assert state.user_of(session_id) is None
    assert answer("PING", state) == ""


async def test_agent_websocket_gives_a_token() -> None:
    state = SsoState(user="ops_user")
    server = await start_agent("127.0.0.1", 0, state)
    port = next(iter(server.sockets)).getsockname()[1]
    try:
        # ems-auth's websocket-client sends Origin twice: taken, as by the real agent.
        twice = {"Origin": "http://127.0.0.1:9000"}
        async with connect(f"ws://127.0.0.1:{port}/", origin="http://127.0.0.1:9000", additional_headers=twice) as ws:
            await ws.send(AGENT_ASK)
            token = await ws.recv()
        assert isinstance(token, str) and token in state.tokens
        state.logout()
        async with connect(f"ws://127.0.0.1:{port}/") as ws:
            await ws.send(AGENT_ASK)
            assert await ws.recv() == "LOGOUT"
    finally:
        server.close()
        await server.wait_closed()


@pytest.fixture
def logged_in():
    sso_state.logout()
    sso_state.login("ops_user")
    yield sso_state
    sso_state.logout()


async def test_four_steps_then_ems_login(client: AsyncClient, logged_in: SsoState) -> None:
    start = "http://testserver/ems/start"
    # 1. No session yet: the SSO login page.
    res = await client.get(start)
    assert "sso-login.form" in res.text
    # 2. The agent's token (same state as the WebSocket answers from).
    token = answer(AGENT_ASK, logged_in)
    # 3. Exchange: session cookie, back to the start page.
    res = await client.get("/sso/exchange", params={"url": start, "token": token}, follow_redirects=True)
    assert res.status_code == 200
    assert SESSION_COOKIE in client.cookies
    # 4. The start page hands the ssoId to the app, in the form ems-auth reads.
    match = re.search(SSOID_PATTERN, res.text)
    assert match
    sso_id = match.group(1)
    # common.login.login accepts it as is, like the real EMS.
    res = await client.post(LOGIN, content=login_body(sso_id), headers={"Content-Type": "text/xml"})
    row = NexacroParser.parse_xml(res.text).datasets["ds_UserInfo"].to_dict_list()[0]
    assert row["ssoId"] == "ops_user"


async def test_bad_token_and_logout(client: AsyncClient, logged_in: SsoState) -> None:
    res = await client.get("/sso/exchange", params={"url": "/ems/start", "token": "nope"})
    assert res.status_code == 401 and "sso-login.form" in res.text
    # Another host is never a redirect target.
    token = answer(AGENT_ASK, logged_in)
    res = await client.get("/sso/exchange", params={"url": "http://evil.example/x", "token": token})
    assert res.headers["location"] == "/x"
    # Logging out of SSO ends the session.
    await client.post("/admin/sso/logout")
    res = await client.get("/ems/start")
    assert "sso-login.form" in res.text


async def test_admin_chooses_the_logged_in_user(client: AsyncClient, logged_in: SsoState) -> None:
    res = await client.post("/admin/sso/login", json={"username": "TEST_REQUESTOR"})
    assert res.status_code == 200 and res.json()["user"] == "test_requestor"
    assert {"username": "ops_user", "name": "Employee 039"} in res.json()["users"]
    assert (await client.post("/admin/sso/login", json={"username": "nobody"})).status_code == 404
    assert "test_requestor" in (await client.get("/admin/sso/ui")).text
