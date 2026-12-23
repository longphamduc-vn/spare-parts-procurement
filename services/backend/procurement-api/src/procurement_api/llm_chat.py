"""The company LLM chat service: one question in, one answer out.

The service takes ``{"user_id", "message", "model"}`` as JSON and answers ``answer`` with token
counts. procurement-api calls it for the signed-in user (``user_id`` is their login name), so the
browser never talks to it (it only accepts its own site). Address and model come from
``PROCUREMENT_API_LLM_URL`` / ``PROCUREMENT_API_LLM_MODEL``; ems-simulation answers ``/llm/chat``.

Each call is one line of the call log (system ``llm``); the message itself is never logged. An
answer that cannot be read logs its status, content type, JSON keys and ``operation``, never its text.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any

import httpx
from ems_auth import calls

from procurement_api import llm_sso
from procurement_api.errors import AppError
from procurement_api.settings import LlmSettings

logger = logging.getLogger("procurement_api.llm_chat")

SYSTEM = "llm"
MAX_MESSAGE_CHARS = 8000
OPERATION_LOG_CHARS = 300


@dataclass(frozen=True)
class ChatAnswer:
    answer: str
    model: str
    input_tokens: int = 0
    input_total_tokens: int = 0
    output_tokens: int = 0
    response_seconds: float = 0.0
    links: list[str] = field(default_factory=list)


def _int(value: Any) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return 0


def _float(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def answer_from(body: Any, model: str) -> ChatAnswer:
    """The service's JSON answer; one without a text answer is an error."""
    if llm_sso.wants_login(body):
        # HTTP 200 {"operation": "login"}: no SSO login page is set, or the SSO session was refused.
        raise AppError("The LLM service wants a sign-in.", code="LLM_FORBIDDEN", status_code=502)
    if not isinstance(body, dict) or not isinstance(body.get("answer"), str):
        shape = sorted(body)[:20] if isinstance(body, dict) else type(body).__name__
        # ``operation`` is a control field of the service, not the answer: its value shows what it wants.
        operation = repr(body.get("operation"))[:OPERATION_LOG_CHARS] if isinstance(body, dict) else "-"
        logger.warning("LLM answer without a text answer: %s, operation=%s", shape, operation)
        raise AppError("The LLM service answered without an answer.", code="LLM_BAD_ANSWER", status_code=502)
    links = body.get("links")
    return ChatAnswer(
        answer=body["answer"],
        model=str(body.get("model") or model),
        input_tokens=_int(body.get("input_token")),
        input_total_tokens=_int(body.get("input_total_token")),
        output_tokens=_int(body.get("output_token")),
        response_seconds=_float(body.get("response_second")),
        links=[str(x) for x in links] if isinstance(links, list) else [],
    )


async def _post(config: LlmSettings, payload: dict[str, str], transport: httpx.AsyncBaseTransport | None,
                cookies: llm_sso.Cookies | None) -> httpx.Response:
    since = calls.started()
    try:
        async with httpx.AsyncClient(timeout=config.timeout_seconds, transport=transport,
                                     cookies=cookies) as client:
            resp = await client.post(config.url, json=payload)
    except httpx.TimeoutException as exc:
        calls.record(SYSTEM, "chat", ok=False, since=since, error=type(exc).__name__)
        raise AppError(f"The LLM service did not answer within {int(config.timeout_seconds)} s.",
                       code="LLM_TIMEOUT", status_code=504) from exc
    except httpx.HTTPError as exc:
        calls.record(SYSTEM, "chat", ok=False, since=since, error=type(exc).__name__)
        raise AppError(f"The LLM service is not reachable ({type(exc).__name__}).",
                       code="LLM_UNAVAILABLE", status_code=503) from exc
    calls.record(SYSTEM, "chat", ok=resp.status_code < 400, since=since, status=resp.status_code)
    return resp


def _json_or_none(resp: httpx.Response) -> Any:
    try:
        return resp.json()
    except ValueError:
        return None


async def _send(config: LlmSettings, payload: dict[str, str],
                transport: httpx.AsyncBaseTransport | None) -> httpx.Response:
    """One question; with an SSO login page set, sent with the session's cookies, which are opened
    again once when the service asks for a sign-in."""
    if config.sso is None or not config.sso_login_url:
        return await _post(config, payload, transport, None)
    for fresh in (False, True):
        jar = await llm_sso.cookies(config.sso, config.sso_login_url, check_url=config.sso_check_url, fresh=fresh)
        resp = await _post(config, payload, transport, jar)
        if not llm_sso.wants_login(_json_or_none(resp)):
            break
    return resp


async def chat(config: LlmSettings, user_id: str, message: str, *,
               transport: httpx.AsyncBaseTransport | None = None) -> ChatAnswer:
    """Ask the service one question for ``user_id``."""
    if not config.enabled:
        raise AppError("The assistant is not set up (PROCUREMENT_API_LLM_URL and PROCUREMENT_API_LLM_MODEL).",
                       code="LLM_NOT_CONFIGURED", status_code=503)
    text = message.strip()
    if not text:
        raise AppError("Write a question.", code="LLM_EMPTY_MESSAGE", status_code=422)
    if len(text) > MAX_MESSAGE_CHARS:
        raise AppError(f"The question is longer than {MAX_MESSAGE_CHARS} characters.",
                       code="LLM_MESSAGE_TOO_LONG", status_code=422)
    resp = await _send(config, {"user_id": user_id, "message": text, "model": config.model}, transport)
    if resp.status_code in (401, 403):
        raise AppError("The LLM service refused the request (it may need a sign-in or a key).",
                       code="LLM_FORBIDDEN", status_code=502)
    if resp.status_code >= 400:
        raise AppError(f"The LLM service answered HTTP {resp.status_code}.", code="LLM_ERROR", status_code=502)
    try:
        body = resp.json()
    except ValueError as exc:
        # A sign-in page instead of JSON: the service wants a browser session.
        logger.warning("LLM answer is not JSON: HTTP %s, %s, %d bytes", resp.status_code,
                       resp.headers.get("content-type", "-"), len(resp.content))
        raise AppError("The LLM service did not answer JSON (it may need a sign-in).",
                       code="LLM_BAD_ANSWER", status_code=502) from exc
    return answer_from(body, config.model)
