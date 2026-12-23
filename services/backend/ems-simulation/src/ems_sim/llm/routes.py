"""Simulated company LLM chat: one JSON request, one JSON answer, as the real service.

The request is ``{"user_id", "message", "model"}``; the answer carries ``answer``, the token
counts, ``api_index``, ``response_second``, ``links`` and ``model``. The answer is made from the
message, so the same question always gets the same text.

Settings for local testing (in .env):
    PROCUREMENT_API_LLM_URL=http://127.0.0.1:9000/llm/chat
    PROCUREMENT_API_LLM_MODEL=sim-model

A message starting with ``FAIL:`` answers HTTP 500, to try the error path. A message asking for
"one JSON object" (procurement-api's quote description) gets that JSON: a search by a model
finds it with a source link unless the model contains ``NOTFOUND``; a draft has no link.
A substitute search (procurement-api's substitute models) names ``<model>-N2`` (successor) and
``<model>-ALT`` (equivalent) with a source link; a part without a model gets one unsourced guess.
"""

from __future__ import annotations

import json
import re
from typing import Any

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

CHAT_PATH = "/llm/chat"
FAIL_PREFIX = "FAIL:"
#: Tokens the real service counts before the message (its system prompt).
PROMPT_TOKENS = 450

llm_router = APIRouter(tags=["Simulated LLM"])


class ChatIn(BaseModel):
    user_id: str = Field(min_length=1, max_length=100)
    message: str = Field(min_length=1)
    model: str = Field(min_length=1, max_length=100)


def _tokens(text: str) -> int:
    return max(1, len(text.split()))


_FIELD = re.compile(r"^(Model|EMS description|Machine): *(.*)$", re.M)
JSON_ASK = "one JSON object"


def described(message: str) -> tuple[str, list[str]]:
    """The quote description JSON for a search or draft prompt, and its source links."""
    facts = {k: v.strip() for k, v in _FIELD.findall(message)}
    model, text = facts.get("Model", "-"), facts.get("EMS description", "")
    name = text.split("**", 1)[0].strip() or "Linh kiện"
    if message.startswith("Search") and model not in ("", "-") and "NOTFOUND" not in model:
        body = {"found": True, "name": f"{name} (mô phỏng)", "use": "Dùng trong thiết bị sản xuất",
                "material": "Thép không gỉ", "specs": f"Model {model}"}
        return json.dumps(body, ensure_ascii=False), [f"https://example.com/datasheet/{model}"]
    body = {"found": False, "name": f"{name} (nháp mô phỏng)",
            "use": f"Dùng trên máy {facts.get('Machine', '-')}", "material": "", "specs": text}
    return json.dumps(body, ensure_ascii=False), []


SUBSTITUTE_ASK = "models that replace"


def substitutes(message: str) -> tuple[str, list[str]]:
    """Two replacement models of the asked one, with a source; none known without a model."""
    facts = {k: v.strip() for k, v in _FIELD.findall(message)}
    model = facts.get("Model", "-")
    if model in ("", "-") or "NOTFOUND" in model:
        rows = [{"maker": "SIM", "model": "SIM-GENERIC-01", "kind": "equivalent", "confidence": "low",
                 "reason": "Đoán theo mô tả (mô phỏng)"}]
        return json.dumps({"candidates": rows}, ensure_ascii=False), []
    rows = [{"maker": "SIM", "model": f"{model}-N2", "kind": "successor", "confidence": "high",
             "reason": "Đời mới thay model cũ (mô phỏng)"},
            {"maker": "SIM", "model": f"{model}-ALT", "kind": "equivalent", "confidence": "medium",
             "reason": "Cùng kích thước lắp (mô phỏng)"}]
    return json.dumps({"candidates": rows}, ensure_ascii=False), [f"https://example.com/substitute/{model}"]


@llm_router.post(CHAT_PATH)
async def chat(body: ChatIn) -> JSONResponse:
    if body.message.startswith(FAIL_PREFIX):
        return JSONResponse({"detail": "simulated failure"}, status_code=500)
    links: list[str] = []
    if SUBSTITUTE_ASK in body.message:
        answer, links = substitutes(body.message)
    elif JSON_ASK in body.message:
        answer, links = described(body.message)
    else:
        answer = f"(simulated {body.model}) You asked: {body.message.strip()}"
    tokens_in = _tokens(body.message)
    out: dict[str, Any] = {
        "answer": answer,
        "input_token": tokens_in,
        "input_total_token": PROMPT_TOKENS + tokens_in,
        "output_token": _tokens(answer),
        "api_index": "0",
        "response_second": 0.01,
        "links": links,
        "model": body.model,
    }
    return JSONResponse(out)
