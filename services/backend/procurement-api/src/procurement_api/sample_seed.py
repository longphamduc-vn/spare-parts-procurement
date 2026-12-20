"""Sample data for a demo or development database (``.\\run.ps1 sample``, ``cli seed-sample``).

``seed/sample/*.json`` holds fictional, anonymous rows covering every case the screens show:
master data, People (contacts and user roles included), shared settings, requisitions in every status,
replenishment rules and substitute groups, item names and lead times, the EBOM (``ebom_sample``) and
login log events. Items, stock and purchase orders come from (simulated) EMS; only the items the sample
EBOM uses are stored, as a lookup of the simulator stores them.

The seed only adds what is missing, so it never overwrites what was saved and may run again:
a master-data row, person or requisition whose key is stored is left as it is;
settings are loaded key by key; replenishment data, substitute groups, the EBOM and the login log
only into empty tables.
Master data goes through the same checks as a save from the web (``apply_batch``, the
organisation ``org_save``); a sample row
those checks refuse against what is stored (a machine of a team not in the tree) is
skipped and counted, the rest is added. The CLI refuses a database bound to the real EMS.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api import (
    ebom_sample,
    equipment_lines,
    personnel_save,
    production_models,
    substitutes,
)
from procurement_api.auth import permissions as perms
from procurement_api.db import create_engine, create_sessionmaker, utcnow
from procurement_api.errors import AppError
from procurement_api.master_data import KINDS, BatchChange, apply_batch
from procurement_api.models import (
    AppConfig,
    EbomProcessItem,
    EbomRow,
    ItemNote,
    LoginEvent,
    Org,
    PartGroup,
    Person,
    ReplenishmentDoc,
    Requisition,
    SubstituteGroup,
)
from procurement_api.models.app_config import CONFIG_KEYS
from procurement_api.org_save import save as save_org
from procurement_api.personnel import Editor
from procurement_api.replenishment import import_sample
from procurement_api.requisitions import Actor, import_documents

SEED_DIR = Path(__file__).resolve().parents[2] / "seed" / "sample"
# Master-data files in load order: each refers to the ones before ("org" is the organisation tree).
MASTER_ORDER = ("processes", "org", "equipment")
SEED_USER = "seed-sample"
# Saves of the EBOM and substitute groups go through the checks of the screens, as a super admin.
SEED_ACTOR = Actor(sso_id=SEED_USER, employee_id="", name=SEED_USER, role=perms.ADMIN, super_admin=True)
# Every sample address is on example.com: the CC of the sample people is checked against it.
SAMPLE_MAIL_DOMAINS = ("example.com",)


@dataclass
class SeedResult:
    #: Rows added, by file.
    loaded: dict[str, int] = field(default_factory=dict)
    #: Master-data rows refused by the checks against the stored data, by file.
    skipped: dict[str, int] = field(default_factory=dict)

    def line(self) -> str:
        added = [f"{k} {v}" for k, v in self.loaded.items() if v]
        text = ("Sample data added: " + ", ".join(added)) if added else "Sample data: nothing to add"
        refused = [f"{k} {v}" for k, v in self.skipped.items() if v]
        return text + (f". Skipped (they clash with the stored data): {', '.join(refused)}" if refused else ".")


def _read(seed_dir: Path, name: str) -> Any:
    path = seed_dir / f"{name}.json"
    if not path.exists():
        raise AppError(f"{path.name} is missing in {seed_dir}.", code="SEED_INVALID")
    return json.loads(path.read_text(encoding="utf-8"))


def _rows(seed_dir: Path, name: str) -> list[dict[str, Any]]:
    rows = _read(seed_dir, name)
    if not isinstance(rows, list):
        raise AppError(f"{name}.json: expected a list of rows.", code="SEED_INVALID")
    return rows


async def _count(db: AsyncSession, model: Any) -> int:
    return (await db.scalar(select(func.count()).select_from(model))) or 0


async def _save_valid(db: AsyncSession, name: str, rows: list[dict[str, Any]]) -> int:
    """Save the rows the checks accept; returns how many were refused."""
    kind, refused = KINDS[name], 0
    while rows:
        try:
            await apply_batch(db, kind, BatchChange(rows), SEED_USER)
            break
        except AppError as exc:
            if exc.code != "MASTER_DATA_INVALID":
                raise
            bad = {str(e.get("key")) for e in (exc.extra or {}).get("errors") or []}
            kept = [r for r in rows if str(r.get(kind.key, "")).strip().upper() not in
                    {b.upper() for b in bad}]
            if len(kept) == len(rows):
                raise  # a problem not tied to a row: never loop on it
            refused += len(rows) - len(kept)
            rows = kept
    return refused


async def _seed_org(db: AsyncSession, seed_dir: Path) -> int:
    """The sample tree, nodes not stored yet; it must pass the checks as a whole (no row skipped)."""
    stored = set(await db.scalars(select(Org.code)))
    rows = [r for r in _rows(seed_dir, "org") if str(r.get("code", "")).strip().upper() not in stored]
    if rows:
        await save_org(db, rows, [], SEED_USER)
    return len(rows)


async def _seed_master(db: AsyncSession, seed_dir: Path, result: SeedResult) -> None:
    for name in MASTER_ORDER:
        if name == "org":
            result.loaded[name] = await _seed_org(db, seed_dir)
            continue
        kind = KINDS[name]
        stored = {str(k) for k in await db.scalars(select(getattr(kind.model, kind.key)))}
        rows = [r for r in _rows(seed_dir, name) if str(r.get(kind.key, "")).strip() not in stored]
        refused = await _save_valid(db, name, rows)
        result.loaded[name], result.skipped[name] = len(rows) - refused, refused


async def _seed_line_models(db: AsyncSession, seed_dir: Path) -> int:
    """The models of the sample lines that have none yet, each for every process the line runs;
    those in ``not_planned`` have no production plan."""
    known = {x.id: x for x in await equipment_lines.list_lines(db)}
    rows: list[production_models.ModelData] = []
    added = 0
    for row in _rows(seed_dir, "line-models"):
        line = known.get(str(row.get("line_id", "")))
        if line is None or line.models or not line.processes:
            continue
        idle = set(row.get("not_planned") or [])
        rows += [production_models.ModelData(production_models.ModelKey(line.id, process, str(model)), model not in idle)
                 for process in line.processes for model in row.get("models") or []]
        added += 1
    await production_models.save_batch(db, rows, [], SEED_USER)
    return added


async def _seed_people(db: AsyncSession, seed_dir: Path) -> int:
    """The sample people not stored yet, saved as People saves a batch: every row must pass
    (team and part on the sample tree, tasks, CC inside ``SAMPLE_MAIL_DOMAINS``); then when
    those with a login last signed in (``last_login_days_ago``)."""
    stored = set(await db.scalars(select(Person.employee_no)))
    rows = [r for r in _rows(seed_dir, "personnel") if str(r.get("employee_no", "")).strip().upper() not in stored]
    if not rows:
        return 0
    ctx = personnel_save.SaveContext(editor=Editor(by=SEED_USER, super_admin=True), domains=SAMPLE_MAIL_DOMAINS)
    await personnel_save.save(db, rows, [], ctx)
    now = utcnow()
    for row in rows:
        if (days := row.get("last_login_days_ago")) is not None:
            person = await db.get(Person, str(row["employee_no"]).upper())
            if person is not None:
                person.last_login_at = now - timedelta(days=days)
    await db.commit()
    return len(rows)


async def _seed_config(db: AsyncSession, seed_dir: Path) -> int:
    values = _read(seed_dir, "config")
    if not isinstance(values, dict) or set(values) - set(CONFIG_KEYS):
        raise AppError(f"config.json: expected settings by key ({', '.join(CONFIG_KEYS)}).",
                       code="SEED_INVALID")
    stored = set(await db.scalars(select(AppConfig.key)))
    rows = [AppConfig(key=k, value=v, version=1, updated_by=SEED_USER)
            for k, v in values.items() if k not in stored]
    db.add_all(rows)
    await db.commit()
    return len(rows)


async def _seed_requisitions(db: AsyncSession, seed_dir: Path) -> int:
    stored = set(await db.scalars(select(Requisition.id)))
    docs = [d for d in _rows(seed_dir, "requisitions") if d.get("id") not in stored]
    count = await import_documents(db, docs, SEED_USER) if docs else 0
    await db.commit()
    return count


async def _seed_replenishment(db: AsyncSession, seed_dir: Path) -> dict[str, int]:
    loaded: dict[str, int] = {}
    if not await _count(db, ReplenishmentDoc) and not await _count(db, ItemNote):
        loaded = await import_sample(db, {"rules": _rows(seed_dir, "rules")}, _read(seed_dir, "item-notes"), SEED_USER)
        await db.commit()
    if not await _count(db, SubstituteGroup):
        loaded["substitute-groups"] = await substitutes.import_sample(db, _rows(seed_dir, "substitute-groups"),
                                                                      SEED_ACTOR)
    return loaded


async def _seed_ebom(db: AsyncSession, seed_dir: Path, result: SeedResult) -> None:
    if await _count(db, EbomRow) or await _count(db, EbomProcessItem) or await _count(db, PartGroup):
        return
    result.loaded["ebom"], result.skipped["ebom"] = await ebom_sample.seed(db, _read(seed_dir, "ebom"), SEED_ACTOR)


async def _seed_login_log(db: AsyncSession, seed_dir: Path) -> int:
    if await _count(db, LoginEvent):
        return 0
    now = utcnow()
    rows = _rows(seed_dir, "login-events")
    for row in rows:
        minutes = int(row.pop("minutes_ago"))
        db.add(LoginEvent(at=now - timedelta(minutes=minutes), **row))
    await db.commit()
    return len(rows)


async def seed_session(db: AsyncSession, seed_dir: Path = SEED_DIR) -> SeedResult:
    """Add the sample rows that are missing; never changes a stored row."""
    result = SeedResult()
    await _seed_master(db, seed_dir, result)
    result.loaded["line-models"] = await _seed_line_models(db, seed_dir)
    result.loaded["personnel"] = await _seed_people(db, seed_dir)
    result.loaded["config"] = await _seed_config(db, seed_dir)
    result.loaded["requisitions"] = await _seed_requisitions(db, seed_dir)
    result.loaded.update(await _seed_replenishment(db, seed_dir))
    await _seed_ebom(db, seed_dir, result)
    result.loaded["login-events"] = await _seed_login_log(db, seed_dir)
    return result


async def seed_sample(database_url: str, seed_dir: Path = SEED_DIR) -> SeedResult:
    engine = create_engine(database_url)
    try:
        async with create_sessionmaker(engine)() as db:
            return await seed_session(db, seed_dir)
    finally:
        await engine.dispose()

