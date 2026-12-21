"""Simulated company LLM chat: one JSON request, one JSON answer, as the real service.

The request is ``{"user_id", "message", "model"}``; the answer carries ``answer``, the token
counts, ``api_index``, ``response_second``, ``links`` and ``model``. The answer is made from the
message, so the same question always gets the same text.

Settings for local testing (in .env):
    PROCUREMENT_API_LLM_URL=http://127.0.0.1:9000/llm/chat
    PROCUREMENT_API_LLM_MODEL=sim-model

A message starting with ``FAIL:`` answers HTTP 500, to try the error path.
"""

from __future__ import annotations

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


@llm_router.post(CHAT_PATH)
async def chat(body: ChatIn) -> JSONResponse:
    if body.message.startswith(FAIL_PREFIX):
        return JSONResponse({"detail": "simulated failure"}, status_code=500)
    answer = f"(simulated {body.model}) You asked: {body.message.strip()}"
    tokens_in = _tokens(body.message)
    out: dict[str, Any] = {
        "answer": answer,
        "input_token": tokens_in,
        "input_total_token": PROMPT_TOKENS + tokens_in,
        "output_token": _tokens(answer),
        "api_index": "0",
        "response_second": 0.01,
        "links": [],
        "model": body.model,
    }
    return JSONResponse(out)
