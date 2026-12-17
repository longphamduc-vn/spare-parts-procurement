"""Sample data (seed/sample) and `procurement-api seed-sample`."""

from __future__ import annotations

import asyncio
import json
import re
from typing import Any

import pytest
from sqlalchemy import func, select
from typer.testing import CliRunner

from procurement_api import cli
from procurement_api.db import create_engine, create_sessionmaker
from procurement_api.master_data import KINDS, BatchChange, apply_batch
from procurement_api.models import Requisition
from procurement_api.models.requisition import REQUISITION_STATUSES
from procurement_api.sample_seed import MASTER_ORDER, SEED_DIR, seed_sample
from procurement_api.settings import AuthSettings, Settings

SIM = "http://127.0.0.1:9000"


def _seed(name: str) -> Any:
    return json.loads((SEED_DIR / f"{name}.json").read_text(encoding="utf-8"))


def test_seed_loads_every_file_then_adds_nothing(migrated: str) -> None:
    first = asyncio.run(seed_sample(migrated)).loaded
    for name in (*MASTER_ORDER, "personnel", "contacts", "users", "requisitions", "login-events"):
        assert first[name] == len(_seed(name)) > 0, name
    again = asyncio.run(seed_sample(migrated))
    assert not any(again.loaded.values())
    assert again.line() == "Sample data: nothing to add."


def test_rows_that_clash_with_stored_data_are_skipped(migrated: str) -> None:
    async def store_line() -> None:
        engine = create_engine(migrated)
        async with create_sessionmaker(engine)() as db:
            await apply_batch(db, KINDS["processes"], BatchChange([{"code": "PA", "name": "Process A"}]), "t")
            await apply_batch(db, KINDS["lines"], BatchChange([{"id": "#201", "processes": ["PA"]}]), "t")
        await engine.dispose()

    asyncio.run(store_line())
    result = asyncio.run(seed_sample(migrated))
    on_201 = [e for e in _seed("em-nos") if e["line"] == "#201"]
    assert result.skipped["em-nos"] == sum(1 for e in on_201 if e["process"] != "PA") > 0
    assert result.loaded["em-nos"] == len(_seed("em-nos")) - result.skipped["em-nos"]
    assert result.loaded["requisitions"] == len(_seed("requisitions"))
    assert "Skipped (they clash with the stored data): em-nos" in result.line()


def test_requisitions_cover_every_status_and_purpose(migrated: str) -> None:
    asyncio.run(seed_sample(migrated))

    async def read() -> tuple[set[str], set[str]]:
        engine = create_engine(migrated)
        async with create_sessionmaker(engine)() as db:
            rows = (await db.execute(select(Requisition.status, Requisition.purpose))).all()
            assert await db.scalar(select(func.count()).select_from(Requisition)) == len(rows)
        await engine.dispose()
        return {r.status for r in rows}, {r.purpose for r in rows}

    statuses, purposes = asyncio.run(read())
    assert statuses == set(REQUISITION_STATUSES)
    assert purposes == {"PURCHASE", "QUOTE_ONLY"}


def test_sample_data_is_anonymous() -> None:
    for path in SEED_DIR.glob("*.json"):
        text = path.read_text(encoding="utf-8")
        emails = set(re.findall(r"@([\w.-]+)", text))
        assert emails <= {"example.com"}, path.name


def test_cli_seeds_a_simulator_database(database_url: str, monkeypatch: pytest.MonkeyPatch) -> None:
    settings = Settings(env="test", database_url=database_url, auth=AuthSettings(ems_base_url=SIM))
    monkeypatch.setattr(cli, "get_settings", lambda: settings)
    result = CliRunner().invoke(cli.app, ["seed-sample"])
    assert result.exit_code == 0, result.output
    assert "Sample data added:" in result.output


def test_cli_refuses_the_real_ems(database_url: str, monkeypatch: pytest.MonkeyPatch) -> None:
    settings = Settings(env="test", database_url=database_url,
                        auth=AuthSettings(ems_base_url="http://ems.example.corp",
                                          sso_host="http://sso.example.corp",
                                          sso_agent_url="ws://127.0.0.1:28083/"))
    monkeypatch.setattr(cli, "get_settings", lambda: settings)
    result = CliRunner().invoke(cli.app, ["seed-sample"])
    assert result.exit_code == 1
    assert "only for the simulator" in result.output
