"""Seed data of the ``sample`` profile: master data, People, requisitions and replenishment data
(docs/sso-simulation-and-api-data-plan.md).

The files in ``seed/sample/*.json`` are written by procurement-web's
``scripts/export-sample-seed.ts``, in the API's row format. They are loaded only into an empty
database of the ``sample`` profile, through the same checks as a save from the web. Requisitions
and replenishment data (rules, substitute groups, custom names, lead times) are each loaded on
their own when none is stored yet, so a database seeded before they existed gets them too.
Shared settings (``config.json``: LEC reviewers, SG targets) are loaded key by key, only for a key
not saved yet.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.db import create_engine, create_sessionmaker
from procurement_api.errors import AppError
from procurement_api.master_data import KINDS, BatchChange, apply_batch
from procurement_api.models import (
    AppConfig,
    Department,
    EmNo,
    ItemNote,
    Line,
    Part,
    Personnel,
    Process,
    ReplenishmentDoc,
    Requisition,
    Team,
    Unit,
)
from procurement_api.models.app_config import CONFIG_KEYS
from procurement_api.personnel import upsert_many
from procurement_api.replenishment import import_sample
from procurement_api.requisitions import import_documents

SEED_DIR = Path(__file__).resolve().parents[2] / "seed" / "sample"
# Master-data kinds in load order: each refers to the ones before.
MASTER_ORDER = ("departments", "processes", "lines", "teams", "parts", "units", "em-nos")
SEED_USER = "seed-sample"
_TABLES = (Department, Process, Line, Team, Part, Unit, EmNo, Personnel)


@dataclass
class SeedResult:
    loaded: dict[str, int] = field(default_factory=dict)
    skipped: bool = False


def _read(seed_dir: Path, name: str) -> list[dict[str, Any]]:
    path = seed_dir / f"{name}.json"
    rows = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(rows, list):
        raise AppError(f"{path.name}: expected a list of rows.", code="SEED_INVALID")
    return rows


async def is_empty(db: AsyncSession) -> bool:
    """True when no master data and no People are stored yet."""
    for model in _TABLES:
        if (await db.scalar(select(func.count()).select_from(model))) or 0:
            return False
    return True


async def _seed_requisitions(db: AsyncSession, seed_dir: Path) -> int | None:
    """Load the sample requisitions when none is stored; None when skipped."""
    if (await db.scalar(select(func.count()).select_from(Requisition))) or 0:
        return None
    if not (seed_dir / "requisitions.json").exists():
        return None
    count = await import_documents(db, _read(seed_dir, "requisitions"), SEED_USER)
    await db.commit()
    return count


async def _seed_replenishment(db: AsyncSession, seed_dir: Path) -> dict[str, int]:
    """Load the sample rules, groups, names and lead times when none is stored."""
    for model in (ReplenishmentDoc, ItemNote):
        if (await db.scalar(select(func.count()).select_from(model))) or 0:
            return {}
    if not (seed_dir / "rules.json").exists():
        return {}
    notes = json.loads((seed_dir / "item-notes.json").read_text(encoding="utf-8"))
    loaded = await import_sample(
        db, {"rules": _read(seed_dir, "rules"), "substitute-groups": _read(seed_dir, "substitute-groups")},
        notes.get("custom_names") or {}, notes.get("lead_times") or {}, SEED_USER)
    await db.commit()
    return loaded


async def _seed_config(db: AsyncSession, seed_dir: Path) -> int:
    """Load the sample settings the server does not have yet; the number of keys loaded."""
    path = seed_dir / "config.json"
    if not path.exists():
        return 0
    values = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(values, dict) or set(values) - set(CONFIG_KEYS):
        raise AppError(f"{path.name}: expected settings by key ({', '.join(CONFIG_KEYS)}).", code="SEED_INVALID")
    stored = set(await db.scalars(select(AppConfig.key)))
    rows = [AppConfig(key=k, value=v, version=1, updated_by=SEED_USER) for k, v in values.items() if k not in stored]
    db.add_all(rows)
    await db.commit()
    return len(rows)


async def _seed_extras(db: AsyncSession, seed_dir: Path, result: SeedResult) -> None:
    if config := await _seed_config(db, seed_dir):
        result.loaded["config"] = config
    count = await _seed_requisitions(db, seed_dir)
    if count is not None:
        result.loaded["requisitions"] = count
    result.loaded.update(await _seed_replenishment(db, seed_dir))


async def seed_session(db: AsyncSession, seed_dir: Path = SEED_DIR, *, if_empty: bool = False) -> SeedResult:
    """Load the seed files. A database that already holds data is refused, or skipped with
    ``if_empty``: the seed never overwrites what was saved."""
    if not await is_empty(db):
        if if_empty:
            result = SeedResult(skipped=True)
            await _seed_extras(db, seed_dir, result)
            return result
        raise AppError("The database already holds master data or People; the sample seed is "
                       "loaded only into an empty database.", code="SEED_DB_NOT_EMPTY")
    result = SeedResult()
    for name in MASTER_ORDER:
        rows = _read(seed_dir, name)
        await apply_batch(db, KINDS[name], BatchChange(rows), SEED_USER)
        result.loaded[name] = len(rows)
    people = _read(seed_dir, "personnel")
    await upsert_many(db, people, overwrite=False, source="SAMPLE")
    result.loaded["personnel"] = len(people)
    await _seed_extras(db, seed_dir, result)
    return result


async def seed_sample(database_url: str, seed_dir: Path = SEED_DIR, *, if_empty: bool = False) -> SeedResult:
    engine = create_engine(database_url)
    try:
        async with create_sessionmaker(engine)() as db:
            return await seed_session(db, seed_dir, if_empty=if_empty)
    finally:
        await engine.dispose()
