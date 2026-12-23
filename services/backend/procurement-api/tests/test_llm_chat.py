"""The assistant asks the company LLM service for the signed-in user; failures carry stable codes."""

import json
from collections.abc import Callable, Iterator
from dataclasses import replace
from typing import Any

import httpx
import pytest
import requests
from ems_auth import EmsUser
from fastapi.testclient import TestClient

from procurement_api import llm_chat
from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.errors import AppError
from procurement_api.settings import AuthSettings, LlmSettings, Settings, _load_llm, load_settings
from tests.fakes import SimSso, sso_login

CONFIG = LlmSettings(url="http://llm.test/chat", model="test-model", timeout_seconds=5)
ANSWER = {"answer": "Hello", "input_token": 1, "input_total_token": 473, "output_token": 22,
          "api_index": "36", "response_second": 1.64, "links": [], "model": "test-model"}
USER = EmsUser("boss01", "1", "VH000001", "Boss", "D1", "Maintenance", "20001")


def transport(handler: Callable[[httpx.Request], httpx.Response]) -> httpx.MockTransport:
    return httpx.MockTransport(handler)


async def test_sends_the_user_message_and_model_and_reads_the_answer() -> None:
    seen: list[dict[str, Any]] = []

    def answer(req: httpx.Request) -> httpx.Response:
        seen.append(json.loads(req.content))
        return httpx.Response(200, json=ANSWER)

    out = await llm_chat.chat(CONFIG, "user01", "  hi  ", transport=transport(answer))
    assert seen == [{"user_id": "user01", "message": "hi", "model": "test-model"}]
    assert (out.answer, out.model, out.input_total_tokens, out.output_tokens, out.response_seconds) == (
        "Hello", "test-model", 473, 22, 1.64)


@pytest.mark.parametrize(
    ("response", "code"),
    [
        (httpx.Response(401), "LLM_FORBIDDEN"),
        (httpx.Response(200, json={"operation": "login"}), "LLM_FORBIDDEN"),
        (httpx.Response(500), "LLM_ERROR"),
        (httpx.Response(200, text="<html>sign in</html>"), "LLM_BAD_ANSWER"),
        (httpx.Response(200, json={"links": []}), "LLM_BAD_ANSWER"),
    ],
)
async def test_a_bad_answer_has_its_code(response: httpx.Response, code: str) -> None:
    with pytest.raises(AppError) as err:
        await llm_chat.chat(CONFIG, "user01", "hi", transport=transport(lambda _r: response))
    assert (err.value.code, err.value.status_code) == (code, 502)


async def test_unreachable_and_slow_service() -> None:
    def down(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=req)

    def slow(req: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=req)

    with pytest.raises(AppError) as err:
        await llm_chat.chat(CONFIG, "user01", "hi", transport=transport(down))
    assert (err.value.code, err.value.status_code) == ("LLM_UNAVAILABLE", 503)
    with pytest.raises(AppError) as err:
        await llm_chat.chat(CONFIG, "user01", "hi", transport=transport(slow))
    assert (err.value.code, err.value.status_code) == ("LLM_TIMEOUT", 504)


async def test_refuses_before_calling_when_off_empty_or_too_long() -> None:
    def never(_r: httpx.Request) -> httpx.Response:
        raise AssertionError("the service must not be called")

    cases = [(LlmSettings(), "hi", "LLM_NOT_CONFIGURED"), (CONFIG, "  ", "LLM_EMPTY_MESSAGE"),
             (CONFIG, "x" * (llm_chat.MAX_MESSAGE_CHARS + 1), "LLM_MESSAGE_TOO_LONG")]
    for config, message, code in cases:
        with pytest.raises(AppError) as err:
            await llm_chat.chat(config, "user01", message, transport=transport(never))
        assert err.value.code == code


def test_settings_read_the_env_and_refuse_the_simulator_in_production(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PROCUREMENT_API_LLM_URL", "http://127.0.0.1:9000/llm/chat")
    monkeypatch.setenv("PROCUREMENT_API_LLM_MODEL", "sim-model")
    monkeypatch.setenv("PROCUREMENT_API_LLM_TIMEOUT", "30")
    llm = load_settings().llm
    assert (llm.enabled, llm.model, llm.timeout_seconds) == (True, "sim-model", 30.0)
    with pytest.raises(ValueError, match="PROCUREMENT_API_LLM_URL"):
        _load_llm("production")


@pytest.fixture
def api(settings: Settings, migrated: str, monkeypatch: pytest.MonkeyPatch) -> Iterator[tuple[TestClient, list[dict[str, Any]]]]:
    seen: list[dict[str, Any]] = []

    def answer(req: httpx.Request) -> httpx.Response:
        seen.append(json.loads(req.content))
        return httpx.Response(200, json=ANSWER)

    real_chat = llm_chat.chat

    async def chat(config: LlmSettings, user_id: str, message: str, **_kw: Any) -> llm_chat.ChatAnswer:
        return await real_chat(config, user_id, message, transport=transport(answer))

    monkeypatch.setattr(llm_chat, "chat", chat)

    def fake_ems(_s: requests.Session, _a: AuthSettings, _sso_id: str) -> EmsUser:
        return USER

    app = create_app(replace(settings, llm=CONFIG), Authenticator(settings.auth, sso=SimSso(), ems=fake_ems))
    with TestClient(app) as c:
        yield c, seen


def test_chat_route_asks_for_the_signed_in_user(api: tuple[TestClient, list[dict[str, Any]]]) -> None:
    client, seen = api
    assert client.post("/api/v1/assistant/chat", json={"message": "hi"}).status_code == 401
    h = {"Authorization": f"Bearer {sso_login(client, 'boss01').json()['token']}"}
    assert client.get("/api/v1/assistant/status", headers=h).json() == {"enabled": True, "model": "test-model"}
    res = client.post("/api/v1/assistant/chat", json={"message": "hi", "user_id": "someone-else"}, headers=h)
    assert res.status_code == 200
    assert res.json()["answer"] == "Hello"
    assert seen == [{"user_id": "boss01", "message": "hi", "model": "test-model"}]


def test_chat_route_says_when_the_assistant_is_off(settings: Settings, migrated: str) -> None:
    def fake_ems(_s: requests.Session, _a: AuthSettings, _sso_id: str) -> EmsUser:
        return USER

    with TestClient(create_app(settings, Authenticator(settings.auth, sso=SimSso(), ems=fake_ems))) as c:
        h = {"Authorization": f"Bearer {sso_login(c, 'boss01').json()['token']}"}
        assert c.get("/api/v1/assistant/status", headers=h).json()["enabled"] is False
        res = c.post("/api/v1/assistant/chat", json={"message": "hi"}, headers=h)
        assert (res.status_code, res.json()["code"]) == (503, "LLM_NOT_CONFIGURED")


async def test_an_unreadable_answer_logs_its_shape_not_its_text(caplog: pytest.LogCaptureFixture) -> None:
    response = httpx.Response(200, json={"detail": "secret text", "answer": None, "operation": {"id": "op-1"}})
    with pytest.raises(AppError):
        await llm_chat.chat(CONFIG, "user01", "hi", transport=transport(lambda _r: response))
    assert "['answer', 'detail', 'operation']" in caplog.text and "operation={'id': 'op-1'}" in caplog.text
    assert "secret text" not in caplog.text


SSO_CONFIG = replace(CONFIG, sso_login_url="https://llm.test/", sso=AuthSettings())


@pytest.fixture
def sso_sessions(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[str]]:
    """Each SSO login gives the cookie ``S=<n>``; the logins are recorded."""
    from ems_auth.config import EmsAuthConfig

    from procurement_api import llm_sso

    opened: list[str] = []

    def opener(_sso: EmsAuthConfig, url: str, _check: str) -> dict[str, str]:
        opened.append(url)
        return {"S": str(len(opened))}

    llm_sso.forget()
    monkeypatch.setattr(llm_sso, "opener", opener)
    yield opened
    llm_sso.forget()


async def test_questions_carry_the_sso_session_opened_once(sso_sessions: list[str],
                                                         caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level("INFO", logger="procurement_api.llm_sso")
    cookies: list[str] = []

    def answer(req: httpx.Request) -> httpx.Response:
        cookies.append(req.headers.get("cookie", ""))
        return httpx.Response(200, json=ANSWER)

    for _ in range(2):
        await llm_chat.chat(SSO_CONFIG, "user01", "hi", transport=transport(answer))
    assert sso_sessions == ["https://llm.test/"] and cookies == ["S=1", "S=1"]
    assert "cookies: ['S']" in caplog.text and "S=1" not in caplog.text


async def test_a_session_the_service_refuses_is_opened_again_once(sso_sessions: list[str]) -> None:
    def answer(req: httpx.Request) -> httpx.Response:
        ok = req.headers.get("cookie") == "S=2"
        return httpx.Response(200, json=ANSWER if ok else {"operation": "login"})

    out = await llm_chat.chat(SSO_CONFIG, "user01", "hi", transport=transport(answer))
    assert out.answer == "Hello" and len(sso_sessions) == 2

    def never(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"operation": "login"})

    with pytest.raises(AppError) as err:
        await llm_chat.chat(SSO_CONFIG, "user01", "hi", transport=transport(never))
    assert err.value.code == "LLM_FORBIDDEN" and len(sso_sessions) == 3


async def test_a_failed_sso_login_has_its_code(monkeypatch: pytest.MonkeyPatch) -> None:
    from ems_auth.errors import LoginError

    from procurement_api import llm_sso

    def fail(*_args: object) -> dict[str, str]:
        raise LoginError("SSO_AGENT_UNREACHABLE", "no agent", status_code=502, step="agent")

    llm_sso.forget()
    monkeypatch.setattr(llm_sso, "opener", fail)
    with pytest.raises(AppError) as err:
        await llm_chat.chat(SSO_CONFIG, "user01", "hi", transport=transport(lambda _r: httpx.Response(200, json=ANSWER)))
    assert err.value.code == "LLM_SSO_FAILED"


def test_the_sso_login_page_is_read_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PROCUREMENT_API_LLM_SSO_LOGIN_URL", " https://llm.test/ ")
    assert _load_llm("development", AuthSettings()).sso_login_url == "https://llm.test/"


class _CheckSession:
    def __init__(self, resp: requests.Response | Exception) -> None:
        self.resp = resp
        self.asked: list[str] = []

    def get(self, url: str, **_kw: Any) -> requests.Response:
        self.asked.append(url)
        if isinstance(self.resp, Exception):
            raise self.resp
        return self.resp


def _json_response(body: object) -> requests.Response:
    resp = requests.Response()
    resp.status_code = 200
    resp._content = json.dumps(body).encode()
    resp.headers["content-type"] = "application/json"
    return resp


def test_the_check_page_logs_its_keys_never_its_values(caplog: pytest.LogCaptureFixture) -> None:
    from procurement_api import llm_sso

    caplog.set_level("INFO", logger="procurement_api.llm_sso")
    session = _CheckSession(_json_response({"user_id": "secret01", "employeenumber": "VH999999"}))
    llm_sso.check_session(session, "https://llm.test/api/auth", 5)  # type: ignore[arg-type]
    assert session.asked == ["https://llm.test/api/auth"]
    assert "HTTP 200, ['employeenumber', 'user_id'], asks to log in: False" in caplog.text
    assert "secret01" not in caplog.text and "VH999999" not in caplog.text
    llm_sso.check_session(_CheckSession(_json_response({"operation": "login"})), "u", 5)  # type: ignore[arg-type]
    assert "asks to log in: True" in caplog.text
    llm_sso.check_session(_CheckSession(requests.ConnectionError()), "u", 5)  # type: ignore[arg-type]
    assert "LLM SSO check failed: ConnectionError" in caplog.text
