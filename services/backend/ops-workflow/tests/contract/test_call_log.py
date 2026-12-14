"""Call log: one JSON line per EMS call / login of the Nexacro connector, and /metrics counts."""

import json
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
import respx

from opsflow import call_log
from opsflow.connectors.nexacro.connector import NexacroConnector
from opsflow.core.logger import dev_log_workflow_finish, dev_log_workflow_start
from opsflow.metrics import GLOBAL_METRICS

FIXTURES_DIR = Path(__file__).parent / "fixtures"
BASE = "https://ems.company.local"


@pytest.fixture
def log_file(tmp_path: Path) -> Iterator[Path]:
    path = call_log.configure(tmp_path)
    assert path is not None
    yield path
    call_log.configure(None)


def lines(path: Path) -> list[dict[str, object]]:
    return [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]


def fixture(name: str) -> str:
    return (FIXTURES_DIR / name).read_text(encoding="utf-8")


@pytest.mark.contract
@respx.mock
async def test_login_call_relogin_are_logged_with_the_workflow(log_file: Path) -> None:
    respx.post(f"{BASE}/login.do").respond(status_code=200, text=fixture("nexacro_login_response.xml"))
    route = respx.post(f"{BASE}/eqp/selectEqpList.do")
    route.side_effect = [
        httpx.Response(200, text=fixture("nexacro_session_expired_response.xml")),
        httpx.Response(200, text=fixture("nexacro_list_response.xml")),
    ]
    connector = NexacroConnector(
        name="ems", base_url=BASE, allowed_services=["/eqp/selectEqpList.do"],
        auth={"username": "ops_user", "password": "secret-pw"},
    )
    dev_log_workflow_start("equipment-sync", "run-123", {})
    try:
        result = await connector.call("/eqp/selectEqpList.do", params={})
    finally:
        dev_log_workflow_finish("equipment-sync", "run-123", "success", 1)
        await connector.close()
    assert result.ok is True

    got = lines(log_file)
    assert [(x["step"], x["ok"]) for x in got] == [
        ("login", True),
        ("selectEqpList.do", False),
        ("relogin", True),
        ("selectEqpList.do", True),
    ]
    assert {x["purpose"] for x in got} == {"workflow:equipment-sync"}
    assert {x["run"] for x in got} == {"run-123"}
    assert {(x["service"], x["system"]) for x in got} == {("ops-workflow", "ems")}
    assert got[-1]["status"] == 200
    assert "secret-pw" not in log_file.read_text(encoding="utf-8")

    metrics = GLOBAL_METRICS.render_prometheus_text()
    assert 'opsflow_session_relogins_total{connector="ems"}' in metrics
    assert "opsflow_connector_requests_total" in metrics


@pytest.mark.contract
@respx.mock
async def test_network_error_and_no_workflow(log_file: Path) -> None:
    respx.post(f"{BASE}/eqp/selectEqpList.do").mock(side_effect=httpx.ConnectError("refused"))
    connector = NexacroConnector(name="ems", base_url=BASE, allowed_services=["/eqp/selectEqpList.do"])
    result = await connector.call("/eqp/selectEqpList.do", params={})
    await connector.close()
    assert result.ok is False
    (line,) = lines(log_file)
    assert (line["purpose"], line["ok"], line["error"], line["status"]) == \
        ("other", False, "CONNECT_ERROR", None)
