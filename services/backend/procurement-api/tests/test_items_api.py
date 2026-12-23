"""Item catalogue: search locally, fetch a Q-code from EMS (ops-workflow) only once."""

import json
from collections.abc import Iterator
from dataclasses import replace

import httpx
import pytest
import requests
from ems_auth import EmsUser, LoginError
from fastapi.testclient import TestClient

from procurement_api import items as svc
from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.directory import OpsflowDirectory
from procurement_api.settings import AuthSettings, Settings
from tests.fakes import SimSso, sso_login

USERS = {"alice01": EmsUser("alice01", "2", "VH000002", "Alice", "D1", "Maintenance", "20001")}
EMS = {
    "QTEST0001": {"item": "QTEST0001", "item_desc": "Hose ** H-6", "catalog_group": "Q4.Hose/Tube",
                  "maker": "ACME", "model": "H-6", "inventory_item_id": "9001"},
    "QTEST0002": {"item": "QTEST0002", "item_desc": "Valve ** V-1", "catalog_group": "Q4.Solenoid Valve",
                  "maker": "Beta", "model": "V-1", "inventory_item_id": "9002"},
}


class Engine:
    def __init__(self) -> None:
        self.asked: list[list[str]] = []
        self.contexts: list[dict | None] = []
        self._last: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/v1/workflows/item-catalog-lookup/runs":
            body = json.loads(request.content)
            self._last = body["inputs"]["item_codes"]
            self.contexts.append(body.get("context"))
            self.asked.append(self._last)
            return httpx.Response(200, json={"run_id": "r1", "status": "success"})
        if request.url.path == "/api/v1/runs/r1/result":
            return httpx.Response(200, json={"ems_items": [EMS[c] for c in self._last if c in EMS]})
        return httpx.Response(404)


@pytest.fixture
def engine() -> Engine:
    svc._misses.clear()
    return Engine()


@pytest.fixture
def client(settings: Settings, migrated: str, engine: Engine) -> Iterator[TestClient]:
    def fake_ems(_s: requests.Session, _a: AuthSettings, sso_id: str) -> EmsUser:
        if sso_id.lower() not in USERS:
            raise LoginError("EMS_USER_NOT_FOUND", "no such user", status_code=401)
        return USERS[sso_id.lower()]

    auth = settings.auth
    directory = OpsflowDirectory("http://engine.test", "k", transport=httpx.MockTransport(engine))
    app = create_app(replace(settings, auth=auth), Authenticator(auth, sso=SimSso(), ems=fake_ems), directory=directory)
    with TestClient(app) as c:
        yield c


def login(c: TestClient) -> dict[str, str]:
    res = sso_login(c, "alice01")
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


def lookup(c: TestClient, h: dict[str, str], codes: list[str], status: int = 200) -> dict:
    res = c.post("/api/v1/items/lookup", json={"codes": codes}, headers=h)
    assert res.status_code == status, res.text
    return res.json()


def test_fetched_from_ems_once_then_searched_locally(client: TestClient, engine: Engine) -> None:
    h = login(client)
    body = lookup(client, h, ["qtest0001", " QTEST0002", "QTEST0001", "QNONE0000"])
    assert [i["item"] for i in body["items"]] == ["QTEST0001", "QTEST0002"]
    assert body["fetched"] == ["QTEST0001", "QTEST0002"]
    assert body["not_found"] == ["QNONE0000"]
    assert engine.asked == [["QTEST0001", "QTEST0002", "QNONE0000"]]  # one run for all codes
    first = body["items"][0]
    assert (first["item_desc"], first["catalog_group"], first["maker"], first["model"]) == \
        ("Hose ** H-6", "Q4.Hose/Tube", "ACME", "H-6")

    body = lookup(client, h, ["QTEST0002", "QNONE0000"])
    assert body["fetched"] == [] and body["not_found"] == ["QNONE0000"]
    assert len(engine.asked) == 1  # in the catalogue; an unknown code is not asked again soon

    res = client.get("/api/v1/items", params={"q": "valve"}, headers=h)
    assert res.status_code == 200
    assert [i["item"] for i in res.json()["items"]] == ["QTEST0002"]
    res = client.get("/api/v1/items", params={"q": "QTEST"}, headers=h)
    assert res.json()["total"] == 2
    res = client.get("/api/v1/items", params={"catalog_group": "Q4.Hose/Tube"}, headers=h)
    assert [i["item"] for i in res.json()["items"]] == ["QTEST0001"]


def test_codes_are_checked(client: TestClient, engine: Engine) -> None:
    h = login(client)
    assert lookup(client, h, ["QT<script>"], status=422)["code"] == "INVALID_ITEM_CODE"
    codes = [f"QX{i:05d}" for i in range(svc.MAX_LOOKUP + 1)]
    assert lookup(client, h, codes, status=422)["code"] == "TOO_MANY_CODES"
    assert engine.asked == []
    assert client.get("/api/v1/items").status_code == 401


def test_the_run_says_who_asked_and_what_for(client: TestClient, engine: Engine) -> None:
    h = login(client)
    res = client.post("/api/v1/items/lookup", json={"codes": ["QTEST0001"]},
                      headers={**h, "X-Screen": "/qcode"})
    assert res.status_code == 200, res.text
    (context,) = engine.contexts
    assert context is not None
    assert (context["actor_id"], context["actor_name"], context["screen"]) ==         ("VH000002", "VH000002 Alice", "/qcode")
    assert context["action"] == "Look up items in EMS"  # the route's summary
