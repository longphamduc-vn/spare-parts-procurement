"""A quote request's Vietnamese description: found by model only with sources, else a draft."""

import json

import httpx

from procurement_api import quote_description as qd
from procurement_api.settings import LlmSettings

CONFIG = LlmSettings(url="http://llm.test/chat", model="test-model", timeout_seconds=5)
PART = qd.PartFacts(item_code="QC-S0001", description="Conveyor Roller ** NV-01", maker="MAKER-01",
                    model="NV-01", machine="CLEAN", process="PA")
FOUND = {"found": True, "name": "Con lăn", "use": "Bóc film", "material": "Nhôm", "specs": "Dài 110 mm"}
DRAFT = {"found": False, "name": "Con lăn băng tải", "use": "Dùng trên máy CLEAN", "material": "", "specs": ""}


def service(*answers: tuple[dict[str, object], list[str]]) -> tuple[httpx.MockTransport, list[str]]:
    """Answers in order; the prompts asked are recorded."""
    asked: list[str] = []
    queue = list(answers)

    def handle(req: httpx.Request) -> httpx.Response:
        asked.append(json.loads(req.content)["message"])
        body, links = queue.pop(0)
        return httpx.Response(200, json={"answer": json.dumps(body, ensure_ascii=False), "links": links})

    return httpx.MockTransport(handle), asked


async def test_a_model_found_with_sources_is_the_description() -> None:
    transport, asked = service((FOUND, ["https://example.com/nv-01"]))
    out = await qd.describe(CONFIG, "user01", PART, transport=transport)
    assert out.found and out.links == ["https://example.com/nv-01"]
    assert out.text == "Tên hàng tiếng Việt: Con lăn\nCông dụng: Bóc film\nChất liệu: Nhôm\nThông số kỹ thuật: Dài 110 mm"
    assert len(asked) == 1 and "Model: NV-01" in asked[0]


async def test_found_without_sources_is_not_trusted_and_a_draft_is_asked() -> None:
    transport, asked = service((FOUND, []), (DRAFT, []))
    out = await qd.describe(CONFIG, "user01", PART, transport=transport)
    assert not out.found and out.links == []
    assert out.text == "Tên hàng tiếng Việt: Con lăn băng tải\nCông dụng: Dùng trên máy CLEAN"
    assert len(asked) == 2 and "Machine: CLEAN" in asked[1]


async def test_a_part_without_model_gets_only_a_draft() -> None:
    transport, asked = service((DRAFT, []))
    out = await qd.describe(CONFIG, "user01", qd.PartFacts(item_code="QC-S0002", description="Coolant"), transport=transport)
    assert not out.found and len(asked) == 1 and asked[0].startswith("Draft")


def test_an_answer_that_is_not_json_is_kept_as_a_draft() -> None:
    assert qd.parse_answer("  Con lăn dùng để bóc film  ") == (False, "Con lăn dùng để bóc film")
    assert qd.parse_answer('Here: {"found": true, "name": "Gương"} done') == (True, "Tên hàng tiếng Việt: Gương")
