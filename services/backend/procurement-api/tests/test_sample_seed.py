"""The sample profile: seed files, loading into an empty database only, /auth/config."""

from __future__ import annotations

import asyncio
import json

import pytest
from fastapi.testclient import TestClient

from procurement_api.api.main import create_app
from procurement_api.db import create_engine, create_sessionmaker
from procurement_api.errors import AppError
from procurement_api.master_data import KINDS, BatchChange, apply_batch, list_rows
from procurement_api.personnel import list_personnel
from procurement_api.sample_seed import MASTER_ORDER, SEED_DIR, seed_sample, seed_session
from procurement_api.settings import Settings, load_settings


def _count(name: str) -> int:
    return len(json.loads((SEED_DIR / f"{name}.json").read_text(encoding="utf-8")))


def test_seed_loads_every_file_once(migrated: str) -> None:
    result = asyncio.run(seed_sample(migrated))
    notes = json.loads((SEED_DIR / "item-notes.json").read_text(encoding="utf-8"))
    note_codes = {c.upper() for c in (*notes["custom_names"], *notes["lead_times"])}
    assert result.loaded == {
        **{name: _count(name) for name in (*MASTER_ORDER, "personnel", "requisitions", "rules", "substitute-groups")},
        "item-notes": len(note_codes),
        "config": len(json.loads((SEED_DIR / "config.json").read_text(encoding="utf-8"))),
    }
    assert result.loaded["config"] == 2
    assert result.loaded["em-nos"] > 0 and result.loaded["personnel"] > 0

    # A database that holds data is never overwritten.
    with pytest.raises(AppError) as err:
        asyncio.run(seed_sample(migrated))
    assert err.value.code == "SEED_DB_NOT_EMPTY"
    again = asyncio.run(seed_sample(migrated, if_empty=True))
    assert again.skipped and again.loaded == {}


def test_requisitions_come_with_their_history_and_reach_an_older_database(migrated: str) -> None:
    from procurement_api import requisitions

    async def run() -> tuple[int, int, int]:
        engine = create_engine(migrated)
        async with create_sessionmaker(engine)() as db:
            # A database seeded before requisitions existed: master data only.
            change = BatchChange([{"code": "PA", "name": "Process A"}])
            await apply_batch(db, KINDS["processes"], change, "t")
            result = await seed_session(db, if_empty=True)
            rows, total = await requisitions.list_requisitions(db, requisitions.RequisitionFilter(limit=2000))
        await engine.dispose()
        return result.loaded["requisitions"], total, sum(len(r.events) for r in rows)

    loaded, total, events = asyncio.run(run())
    seed = json.loads((SEED_DIR / "requisitions.json").read_text(encoding="utf-8"))
    assert loaded == total == len(seed) > 0
    assert events == sum(len(r.get("reviewHistory") or []) for r in seed)


def test_seeded_rows_are_stored(migrated: str) -> None:
    asyncio.run(seed_sample(migrated))

    async def read() -> tuple[int, int]:
        engine = create_engine(migrated)
        async with create_sessionmaker(engine)() as db:
            teams = await list_rows(db, KINDS["teams"])
            people = await list_personnel(db)
        await engine.dispose()
        return len(teams), len(people)

    assert asyncio.run(read()) == (_count("teams"), _count("personnel"))


def test_profile_setting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PROCUREMENT_API_PROFILE", "sample")
    assert load_settings().profile == "sample"
    monkeypatch.setenv("PROCUREMENT_API_PROFILE", "demo")
    with pytest.raises(ValueError):
        load_settings()
    monkeypatch.setenv("PROCUREMENT_API_PROFILE", "sample")
    monkeypatch.setenv("PROCUREMENT_API_ENV", "production")
    with pytest.raises(ValueError):
        load_settings()


def test_auth_config_reports_the_profile(settings: Settings, migrated: str) -> None:
    with TestClient(create_app(settings)) as client:
        assert client.get("/api/v1/auth/config").json()["profile"] == "real"
    sample = Settings(**{**settings.__dict__, "profile": "sample"})
    with TestClient(create_app(sample)) as client:
        assert client.get("/api/v1/auth/config").json()["profile"] == "sample"
