"""Models that may replace a part, suggested by the company LLM and checked against EMS stock.

The LLM is asked for successors or equivalents of the part's maker and model, as JSON, each with
how sure it is. The company service answers from the model's knowledge (it gives no links so far):
an answer rests on sources only when the service returns links, else it is shown as not checked. Each suggested model is then searched in EMS stock;
the ones EMS does not know are the models to register as new codes.
"""

from __future__ import annotations

import json
import logging
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

import httpx

from procurement_api import llm_chat
from procurement_api.errors import AppError
from procurement_api.settings import LlmSettings

logger = logging.getLogger("procurement_api.substitute_models")

#: The most models one answer keeps.
MAX_CANDIDATES = 5
KINDS = ("successor", "equivalent")
CONFIDENCES = ("high", "medium", "low")
_JSON = re.compile(r"\{.*\}", re.S)


@dataclass(frozen=True)
class PartFacts:
    item_code: str
    description: str
    maker: str = ""
    model: str = ""


@dataclass(frozen=True)
class FoundCode:
    item: str
    description: str
    maker: str
    model: str


@dataclass
class Candidate:
    maker: str
    model: str
    kind: str
    reason: str
    #: How sure the LLM says it is: high, medium or low.
    confidence: str = "low"
    codes: list[FoundCode] = field(default_factory=list)
    #: Why EMS could not be asked for this model; empty when it answered.
    search_error: str = ""


@dataclass(frozen=True)
class Suggestion:
    candidates: list[Candidate]
    #: True when the service returned sources for its answer.
    sourced: bool
    #: True when the part has no model: the LLM could only go by the description.
    description_only: bool
    links: list[str] = field(default_factory=list)


#: Looks one model up in EMS stock: the codes it found.
SearchModel = Callable[[str], Awaitable[list[FoundCode]]]


def prompt(p: PartFacts) -> str:
    return (
        "Suggest models that replace this industrial spare part: the maker's successor of a "
        "discontinued model, or an equivalent model of the same or another maker for the same use. "
        f"Give up to {MAX_CANDIDATES}, the most likely first, with how sure you are of each; use "
        "real model numbers only.\n"
        f"Maker: {p.maker or '-'}\nModel: {p.model or '-'}\nEMS description: {p.description}\n"
        # The JSON is described in words, without braces, as the quote description asks it.
        'Reply with one JSON object only, no other text, with the key "candidates": a list of at '
        f'most {MAX_CANDIDATES} objects, each with the keys "maker", "model", "kind" ("successor" '
        'or "equivalent"), "confidence" ("high", "medium" or "low") and "reason" (one short line '
        'in Vietnamese).'
    )


def _text(value: Any, max_len: int) -> str:
    return str(value or "").strip()[:max_len]


def parse_candidates(answer: str, original_model: str = "") -> list[Candidate]:
    """The answer's models; anything that is not the asked JSON gives none."""
    match = _JSON.search(answer)
    try:
        data = json.loads(match.group(0)) if match else None
    except ValueError:
        data = None
    rows = data.get("candidates") if isinstance(data, dict) else None
    if not isinstance(rows, list):
        # Length only: an answer in prose would otherwise read as "no substitute found".
        logger.warning("Substitute answer is not the asked JSON (%d characters)", len(answer))
        return []
    seen = {original_model.strip().upper()} - {""}
    out: list[Candidate] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        model = _text(row.get("model"), 200)
        if not model or model.upper() in seen:
            continue
        seen.add(model.upper())
        kind = _text(row.get("kind"), 20).lower()
        sure = _text(row.get("confidence"), 20).lower()
        out.append(Candidate(maker=_text(row.get("maker"), 200), model=model,
                             kind=kind if kind in KINDS else "equivalent", reason=_text(row.get("reason"), 500),
                             confidence=sure if sure in CONFIDENCES else "low"))
        if len(out) == MAX_CANDIDATES:
            break
    return out


async def suggest(config: LlmSettings, user_id: str, part: PartFacts, search: SearchModel, *,
                  transport: httpx.AsyncBaseTransport | None = None) -> Suggestion:
    """The LLM's replacement models for ``part``, each looked up in EMS stock."""
    out = await llm_chat.chat(config, user_id, prompt(part), transport=transport)
    candidates = parse_candidates(out.answer, part.model)
    for cand in candidates:
        try:
            cand.codes = [c for c in await search(cand.model) if c.item != part.item_code]
        except AppError as exc:
            # One model EMS cannot answer for must not lose the others' answers.
            cand.search_error = exc.detail
    return Suggestion(candidates=candidates, sourced=bool(out.links),
                      description_only=not part.model.strip(), links=out.links)
