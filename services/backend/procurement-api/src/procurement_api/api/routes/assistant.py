"""The assistant: questions to the company LLM service (``procurement_api.llm_chat``).

``GET /api/v1/assistant/status``: whether the assistant is set up, and its model.
``POST /api/v1/assistant/chat``: one question, asked for the signed-in user (their login name).
The service knows a user by login name (``sso_id``), not by employee number.
``POST /api/v1/assistant/quote-description``: the Vietnamese description of a part to quote.
``POST /api/v1/assistant/substitute-models``: models that may replace a part, each searched in EMS.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import item_status, llm_chat, quote_description, substitute_models
from procurement_api.api.auth import CurrentUser
from procurement_api.db import get_session
from procurement_api.settings import Settings

router = APIRouter(prefix="/api/v1/assistant", tags=["Assistant"])
Db = Annotated[AsyncSession, Depends(get_session)]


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
    out = await llm_chat.chat(settings.llm, user.sso_id, body.message)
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
    out = await quote_description.describe(settings.llm, user.sso_id, part)
    return QuoteDescriptionOut(text=out.text, found=out.found, links=out.links)


class SubstituteIn(BaseModel):
    item_code: str = Field(min_length=1, max_length=50)
    description: str = Field(default="", max_length=1000)
    maker: str = Field(default="", max_length=200)
    model: str = Field(default="", max_length=200)


class SubstituteCodeOut(BaseModel):
    item: str
    description: str
    maker: str
    model: str


class SubstituteCandidateOut(BaseModel):
    maker: str
    model: str
    kind: str = Field(description="successor or equivalent")
    reason: str
    confidence: str = Field(description="How sure the LLM is: high, medium or low")
    codes: list[SubstituteCodeOut] = Field(description="EMS codes of this model; empty: not registered")
    search_error: str = Field(description="Why EMS could not be asked; empty when it answered")


class SubstituteOut(BaseModel):
    item_code: str
    candidates: list[SubstituteCandidateOut]
    sourced: bool = Field(description="The LLM gave sources; false: the models are not checked")
    description_only: bool = Field(description="The part has no model: suggested from its description")
    links: list[str]


@router.post("/substitute-models", response_model=SubstituteOut,
             summary="Models that may replace a part, each searched in EMS stock")
async def assistant_substitute_models(body: SubstituteIn, request: Request, db: Db,
                                      user: CurrentUser) -> SubstituteOut:
    settings: Settings = request.app.state.settings
    directory = request.app.state.directory

    async def search(model: str) -> list[substitute_models.FoundCode]:
        found = await item_status.search_stock_items(db, directory, models=[model])
        return [substitute_models.FoundCode(item=i.item, description=i.item_desc, maker=i.maker, model=i.model)
                for i in found.items]

    part = substitute_models.PartFacts(**body.model_dump())
    out = await substitute_models.suggest(settings.llm, user.sso_id, part, search)
    return SubstituteOut(
        item_code=body.item_code,
        candidates=[SubstituteCandidateOut(maker=c.maker, model=c.model, kind=c.kind, reason=c.reason,
                                           confidence=c.confidence,
                                           codes=[SubstituteCodeOut(**vars(f)) for f in c.codes],
                                           search_error=c.search_error)
                    for c in out.candidates],
        sourced=out.sourced,
        description_only=out.description_only,
        links=out.links,
    )
