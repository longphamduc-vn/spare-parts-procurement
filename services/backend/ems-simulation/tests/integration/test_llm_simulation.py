"""Simulated LLM chat: the answer has the real service's fields; FAIL: answers 500."""

import json

from httpx import AsyncClient

from ems_sim.llm.routes import CHAT_PATH


async def test_chat_answers_with_the_real_fields(client: AsyncClient):
    r = await client.post(CHAT_PATH, json={"user_id": "user01", "message": "hi there", "model": "sim-model"})
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"answer", "input_token", "input_total_token", "output_token", "api_index",
                         "response_second", "links", "model"}
    assert body["model"] == "sim-model"
    assert "hi there" in body["answer"]
    assert body["input_token"] == 2 and body["input_total_token"] > body["input_token"]


async def test_chat_refuses_a_missing_field_and_fails_on_request(client: AsyncClient):
    assert (await client.post(CHAT_PATH, json={"user_id": "user01", "model": "m"})).status_code == 422
    r = await client.post(CHAT_PATH, json={"user_id": "user01", "message": "FAIL: boom", "model": "m"})
    assert r.status_code == 500


async def test_a_quote_description_search_finds_a_model_with_a_link_and_drafts_otherwise(client: AsyncClient):
    ask = "one JSON object only"
    search = f"Search the web\nModel: NV-01\nEMS description: Roller ** NV-01\nReply with {ask}"
    body = (await client.post(CHAT_PATH, json={"user_id": "u", "message": search, "model": "m"})).json()
    assert json.loads(body["answer"])["found"] is True and body["links"]
    missing = search.replace("NV-01", "NOTFOUND-1")
    body = (await client.post(CHAT_PATH, json={"user_id": "u", "message": missing, "model": "m"})).json()
    assert json.loads(body["answer"])["found"] is False and body["links"] == []


async def test_a_substitute_search_names_two_models_with_a_source_and_guesses_without_a_model(client: AsyncClient):
    ask = "Suggest models that replace this part\nMaker: M\nModel: NV-01\nEMS description: Roller"
    body = (await client.post(CHAT_PATH, json={"user_id": "u", "message": ask, "model": "m"})).json()
    models = [c["model"] for c in json.loads(body["answer"])["candidates"]]
    assert models == ["NV-01-N2", "NV-01-ALT"] and body["links"]
    assert [c["confidence"] for c in json.loads(body["answer"])["candidates"]] == ["high", "medium"]
    guess = ask.replace("Model: NV-01", "Model: -")
    body = (await client.post(CHAT_PATH, json={"user_id": "u", "message": guess, "model": "m"})).json()
    assert len(json.loads(body["answer"])["candidates"]) == 1 and body["links"] == []
