"""The Vietnamese description a quote request carries: name, use, material and specifications.

The company LLM is asked first to look the part up by its maker and model. Its answer counts as
found only when the service returns source links: the model's own claim is not trusted. Without
links (or without a model) it is asked for a draft from the EMS description and the machine the
part is used on, which the requestor checks and corrects.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field

import httpx

from procurement_api import llm_chat
from procurement_api.settings import LlmSettings

#: The four parts of the description, in the order of the quote mail's column.
PARTS = (("name", "Tên hàng tiếng Việt"), ("use", "Công dụng"), ("material", "Chất liệu"),
         ("specs", "Thông số kỹ thuật"))
_JSON = re.compile(r"\{.*\}", re.S)
_ANSWER_FORMAT = (
    "Reply with one JSON object only, no other text, with the keys "
    '"found" (true or false), "name", "use", "material" and "specs". '
    "Write the four texts in Vietnamese, short, one line each; leave a text empty when unknown."
)


@dataclass(frozen=True)
class PartFacts:
    item_code: str
    description: str
    maker: str = ""
    model: str = ""
    machine: str = ""
    process: str = ""


@dataclass(frozen=True)
class QuoteDescription:
    text: str
    #: True when the answer rests on sources the service returned (``links``).
    found: bool
    links: list[str] = field(default_factory=list)


def search_prompt(p: PartFacts) -> str:
    return (
        "Search the web for this industrial spare part by its maker and model, and describe it "
        "for a customs and purchasing form.\n"
        f"Maker: {p.maker}\nModel: {p.model}\nEMS description: {p.description}\n"
        'Set "found" to false when you cannot find this exact model.\n'
        f"{_ANSWER_FORMAT}"
    )


def draft_prompt(p: PartFacts) -> str:
    return (
        "Draft a description of this industrial spare part for a customs and purchasing form, "
        "from its EMS description and the machine it is used on. Do not invent figures that the "
        "description does not give.\n"
        f"EMS description: {p.description}\nMaker: {p.maker or '-'}\nModel: {p.model or '-'}\n"
        f"Machine: {p.machine or '-'}\nProcess: {p.process or '-'}\n"
        f"{_ANSWER_FORMAT}"
    )


def parse_answer(answer: str) -> tuple[bool, str]:
    """(found, text) of an answer; one that is not the asked JSON is kept as a draft text."""
    match = _JSON.search(answer)
    try:
        data = json.loads(match.group(0)) if match else None
    except ValueError:
        data = None
    if not isinstance(data, dict):
        return False, answer.strip()
    lines = [f"{label}: {str(data.get(key) or '').strip()}" for key, label in PARTS if str(data.get(key) or "").strip()]
    return data.get("found") is True, "\n".join(lines)


async def describe(config: LlmSettings, user_id: str, part: PartFacts, *,
                   transport: httpx.AsyncBaseTransport | None = None) -> QuoteDescription:
    """Looked up by model when the part has one, else (or when not found) a draft to correct."""
    if part.model.strip():
        out = await llm_chat.chat(config, user_id, search_prompt(part), transport=transport)
        found, text = parse_answer(out.answer)
        if found and text and out.links:
            return QuoteDescription(text=text, found=True, links=out.links)
    out = await llm_chat.chat(config, user_id, draft_prompt(part), transport=transport)
    _, text = parse_answer(out.answer)
    return QuoteDescription(text=text, found=False)
