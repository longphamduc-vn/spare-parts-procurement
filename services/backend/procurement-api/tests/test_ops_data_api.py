"""Operations area: connector health (checked by the server) and the database view (ops.database)."""

import asyncio
from collections.abc import Iterator
from dataclasses import replace

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from procurement_api.ops_connectors import ConnectorChecker
from procurement_api.settings import OpsflowSettings, Settings
from tests.test_ops_api import FakeEngine, login, make_client

TABLES = [{"db": "opsflow", "table": "runs", "description": "Runs", "row_count": 2,
           "columns": ["run_id", "status"]}]
ROWS = {"db": "opsflow", "table": "runs", "columns": ["run_id", "status"],
        "rows": [{"run_id": "r1", "status": "success"}], "total": 1, "limit": 25, "offset": 0}


def connector_settings(settings: Settings, ems: str = "http://ems.test") -> Settings:
    auth = replace(settings.auth, ems_base_url=ems, sso_host="http://sso.test",
                   edms_host="http://edms.test")
    return replace(settings, auth=auth, opsflow=OpsflowSettings(url="http://engine"))


class FakeHosts:
    """Each host answers with a status, or does not answer (None)."""

    def __init__(self, answers: dict[str, int | None]) -> None:
        self.answers = answers
        self.seen: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.seen.append(str(request.url))
        status = self.answers.get(request.url.host)
        if status is None:
            raise httpx.ConnectError("refused", request=request)
        return httpx.Response(status)


@pytest.fixture
def engine() -> FakeEngine:
    engine = FakeEngine()
    engine.answers["/api/v1/database/tables"] = httpx.Response(200, json=TABLES)
    engine.answers["/api/v1/database/query"] = httpx.Response(200, json=ROWS)
    return engine


@pytest.fixture
def client(settings: Settings, migrated: str, engine: FakeEngine) -> Iterator[TestClient]:
    with make_client(settings, engine) as c:
        yield c


@pytest.mark.parametrize("route", ["/connectors/health", "/database/tables",
                                   "/database/query?table=runs"])
def test_not_a_super_admin_gets_403(client: TestClient, engine: FakeEngine, route: str) -> None:
    res = client.get(f"/api/v1/ops{route}", headers=login(client, "alice01"))
    assert res.status_code == 403
    assert engine.seen == []


def test_database_tables_and_rows(client: TestClient, engine: FakeEngine) -> None:
    auth = login(client, "boss01")
    tables = client.get("/api/v1/ops/database/tables", headers=auth)
    assert tables.status_code == 200, tables.text
    assert tables.json()[0]["table"] == "runs"
    rows = client.get("/api/v1/ops/database/query",
                      params={"table": "runs", "search": "r1", "order_by": "status",
                              "order_dir": "asc", "limit": 25},
                      headers=auth)
    assert rows.status_code == 200, rows.text
    assert rows.json()["rows"] == [{"run_id": "r1", "status": "success"}]
    sent = engine.seen[-1].url.params
    assert (sent["table"], sent["search"], sent["order_by"], sent["order_dir"]) == \
        ("runs", "r1", "status", "asc")
    assert engine.seen[-1].headers["X-API-Key"] == "ops-key"


@pytest.mark.parametrize("params", [
    {"table": "runs; drop table runs"},
    {"table": "runs", "db": "procurement"},
    {"table": "runs", "order_by": "status desc"},
    {"table": "runs", "limit": 1000},
])
def test_database_query_refuses_bad_parameters(client: TestClient, engine: FakeEngine,
                                               params: dict[str, object]) -> None:
    res = client.get("/api/v1/ops/database/query", params=params, headers=login(client, "boss01"))
    assert res.status_code == 422
    assert engine.seen == []


def test_connectors_are_checked_by_the_server(settings: Settings, migrated: str,
                                              engine: FakeEngine) -> None:
    hosts = FakeHosts({"engine": 200, "ems.test": 404, "sso.test": 503, "edms.test": None})
    cfg = connector_settings(settings)
    with make_client(cfg, engine) as c:
        assert isinstance(c.app, FastAPI)
        c.app.state.ops_connectors = ConnectorChecker(cfg, transport=httpx.MockTransport(hosts))
        res = c.get("/api/v1/ops/connectors/health", headers=login(c, "boss01"))
    assert res.status_code == 200, res.text
    found = {item["name"]: item for item in res.json()}
    assert found["ops-workflow"]["status"] == "online"
    # EMS has no health route: any answer means it is reachable.
    assert (found["ems"]["status"], found["ems"]["http_status"]) == ("online", 404)
    assert found["sso"]["status"] == "error"
    assert (found["edms"]["status"], found["edms"]["detail"]) == ("offline", "ConnectError")
    assert "://" not in res.text, "the answer names systems, never their URLs"


def test_connectors_say_which_are_simulated(settings: Settings) -> None:
    hosts = FakeHosts({"127.0.0.1": 200, "engine": 200, "sso.test": 200, "edms.test": 200})
    checker = ConnectorChecker(connector_settings(settings, ems="http://127.0.0.1:9000"),
                               transport=httpx.MockTransport(hosts))
    found = {item.name: item for item in asyncio.run(checker.check())}
    assert found["ems"].simulated is True
    assert found["sso"].simulated is False
