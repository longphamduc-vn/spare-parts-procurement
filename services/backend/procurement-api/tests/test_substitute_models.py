"""Substitute models: the LLM's JSON read safely, each model searched in EMS, sources kept apart."""

import json

import httpx
import pytest

from procurement_api import substitute_models as sm
from procurement_api.errors import AppError
from procurement_api.settings import LlmSettings

CONFIG = LlmSettings(url="http://llm.test/chat", model="test-model", timeout_seconds=5)
PART = sm.PartFacts(item_code="QC-S0001", description="Conveyor Roller ** NV-01", maker="MAKER-01", model="NV-01")
ROWS = [
    {"maker": "MAKER-01", "model": "NV-02", "kind": "successor", "confidence": "High", "reason": "Đời mới"},
    {"maker": "OTHER", "model": "RX-9", "kind": "Equivalent", "reason": "Cùng kích thước"},
]


def service(answer: str, links: list[str]) -> tuple[httpx.MockTransport, list[str]]:
    asked: list[str] = []

    def handle(req: httpx.Request) -> httpx.Response:
        asked.append(json.loads(req.content)["message"])
        return httpx.Response(200, json={"answer": answer, "links": links})

    return httpx.MockTransport(handle), asked


def codes_of(table: dict[str, list[str]]) -> sm.SearchModel:
    async def search(model: str) -> list[sm.FoundCode]:
        if model == "BROKEN":
            raise AppError("EMS is down", code="OPSFLOW_UNAVAILABLE", status_code=503)
        return [sm.FoundCode(item=c, description="", maker="", model=model) for c in table.get(model, [])]

    return search


async def test_each_model_is_searched_and_the_part_itself_is_left_out() -> None:
    transport, asked = service(json.dumps({"candidates": ROWS}), ["https://example.com/nv"])
    search = codes_of({"NV-02": ["QC-S0001", "QC-S0100"]})
    out = await sm.suggest(CONFIG, "user01", PART, search, transport=transport)
    assert out.sourced and not out.description_only and out.links == ["https://example.com/nv"]
    assert [(c.model, c.kind, c.confidence) for c in out.candidates] == [
        ("NV-02", "successor", "high"), ("RX-9", "equivalent", "low")]
    assert '"confidence" ("high", "medium" or "low")' in asked[0] and "Search the web" not in asked[0]
    assert [f.item for f in out.candidates[0].codes] == ["QC-S0100"]
    assert out.candidates[1].codes == []
    assert "Model: NV-01" in asked[0] and "Maker: MAKER-01" in asked[0]


async def test_an_answer_without_sources_is_not_sourced_and_a_failed_search_keeps_the_others() -> None:
    rows = [{"model": "BROKEN"}, {"model": "RX-9"}]
    transport, _ = service(json.dumps({"candidates": rows}), [])
    part = sm.PartFacts(item_code="QC-S0002", description="Coolant")
    out = await sm.suggest(CONFIG, "user01", part, codes_of({"RX-9": ["QC-S0200"]}), transport=transport)
    assert not out.sourced and out.description_only
    assert out.candidates[0].search_error == "EMS is down"
    assert [f.item for f in out.candidates[1].codes] == ["QC-S0200"]


def test_the_answer_is_read_safely(caplog: pytest.LogCaptureFixture) -> None:
    assert sm.parse_candidates("no idea") == []
    assert "not the asked JSON (7 characters)" in caplog.text and "no idea" not in caplog.text
    assert sm.parse_candidates('{"candidates": "NV-02"}') == []
    many = [{"model": f"M-{i}"} for i in range(9)] + [{"model": "m-1"}, {"model": ""}, "x"]
    out = sm.parse_candidates("Here: " + json.dumps({"candidates": many}) + " done", original_model="m-0")
    assert [c.model for c in out] == ["M-1", "M-2", "M-3", "M-4", "M-5"]
    assert all(c.kind == "equivalent" for c in out)


def test_the_question_has_no_curly_braces() -> None:
    # The company service may read braces in a message as template placeholders.
    assert not set("{}") & set(sm.prompt(PART))
