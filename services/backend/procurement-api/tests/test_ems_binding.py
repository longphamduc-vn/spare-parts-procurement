import asyncio
import sys
import types

import pytest
from typer.testing import CliRunner

from procurement_api import cli
from procurement_api.ems_binding import EmsBindingError, check_ems_binding
from procurement_api.settings import AuthSettings, Settings

SIM = "http://127.0.0.1:9000"
REAL = "http://ems.example.corp"


def test_first_run_records_and_same_url_passes(migrated: str) -> None:
    asyncio.run(check_ems_binding(migrated, SIM))
    asyncio.run(check_ems_binding(migrated, SIM + "/"))


def test_another_ems_is_refused(migrated: str) -> None:
    asyncio.run(check_ems_binding(migrated, SIM))
    with pytest.raises(EmsBindingError, match=f"belongs to EMS_BASE_URL={SIM}.*now {REAL}"):
        asyncio.run(check_ems_binding(migrated, REAL))


def test_serve_refuses_another_ems(
    database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    started: list[str] = []
    monkeypatch.setitem(sys.modules, "uvicorn", types.SimpleNamespace(run=lambda *a, **k: started.append("up")))

    def serve_with(ems_base_url: str) -> int:
        settings = Settings(env="test", database_url=database_url, auth=AuthSettings(ems_base_url=ems_base_url))
        monkeypatch.setattr(cli, "get_settings", lambda: settings)
        return CliRunner().invoke(cli.app, ["serve"]).exit_code

    assert serve_with(SIM) == 0
    assert serve_with(REAL) == 1
    assert started == ["up"]
