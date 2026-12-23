"""The assistant: questions to the company LLM service (``procurement_api.llm_chat``).

``GET /api/v1/assistant/status``: whether the assistant is set up, and its model.
``POST /api/v1/assistant/chat``: one question, asked for the signed-in user (their login name).
``POST /api/v1/assistant/quote-description``: the Vietnamese description of a part to quote.
"""

from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from procurement_api import llm_chat, quote_description
from procurement_api.api.auth import CurrentUser
from procurement_api.settings import Settings

router = APIRouter(prefix="/api/v1/assistant", tags=["Assistant"])


class AssistantStatusOut(BaseModel):
    enabled: bool
    model: str


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=llm_chat.MAX_MESSAGE_CHARS)


class ChatOut(BaseModel):
    answer: str
    model: str
    input_tokens: int
    input_total_tokens: int
    output_tokens: int
    response_seconds: float
    links: list[str]


@router.get("/status", response_model=AssistantStatusOut, summary="Whether the assistant is set up")
async def assistant_status(request: Request, _user: CurrentUser) -> AssistantStatusOut:
    settings: Settings = request.app.state.settings
    return AssistantStatusOut(enabled=settings.llm.enabled, model=settings.llm.model)


@router.post("/chat", response_model=ChatOut, summary="Ask the company LLM one question")
async def assistant_chat(body: ChatIn, request: Request, user: CurrentUser) -> ChatOut:
    settings: Settings = request.app.state.settings
    out = await llm_chat.chat(settings.llm, user.employee_number, body.message)
    return ChatOut(
        answer=out.answer,
        model=out.model,
        input_tokens=out.input_tokens,
        input_total_tokens=out.input_total_tokens,
        output_tokens=out.output_tokens,
        response_seconds=out.response_seconds,
        links=out.links,
    )


class QuoteDescriptionIn(BaseModel):
    item_code: str = Field(min_length=1, max_length=50)
    description: str = Field(min_length=1, max_length=1000)
    maker: str = Field(default="", max_length=200)
    model: str = Field(default="", max_length=200)
    machine: str = Field(default="", max_length=200)
    process: str = Field(default="", max_length=50)


class QuoteDescriptionOut(BaseModel):
    text: str
    found: bool
    links: list[str]


@router.post("/quote-description", response_model=QuoteDescriptionOut,
             summary="Vietnamese name, use, material and specifications of a part to quote")
async def assistant_quote_description(body: QuoteDescriptionIn, request: Request,
                                      user: CurrentUser) -> QuoteDescriptionOut:
    settings: Settings = request.app.state.settings
    part = quote_description.PartFacts(**body.model_dump())
    out = await quote_description.describe(settings.llm, user.employee_number, part)
    return QuoteDescriptionOut(text=out.text, found=out.found, links=out.links)
