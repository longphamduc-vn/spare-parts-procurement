"""Sample data for a demo or development database (``.\\run.ps1 sample``, ``cli seed-sample``).

``seed/sample/*.json`` holds fictional, anonymous rows covering every case the screens show:
master data, People, contacts, user roles, shared settings, requisitions in every status,
replenishment rules and groups, item names and lead times, and login log events. Items, stock
and purchase orders are not here: they come from (simulated) EMS.

The seed only adds what is missing, so it never overwrites what was saved and may run again:
a master-data row, person, contact, user or requisition whose key is stored is left as it is;
settings are loaded key by key; replenishment data and the login log only into empty tables.
Master data goes through the same checks as a save from the web (``apply_batch``, the
organisation ``org_save``); a sample row
those checks refuse against what is stored (an EM No on a line set up without its process) is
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

from procurement_api import personnel_save
from procurement_api.db import create_engine, create_sessionmaker, utcnow
from procurement_api.errors import AppError
from procurement_api.master_data import KINDS, BatchChange, apply_batch
from procurement_api.models import (
    AppConfig,
    AppUser,
    Contact,
    ItemNote,
    LoginEvent,
    Org,
    Personnel,
    ReplenishmentDoc,
    Requisition,
)
from procurement_api.models.app_config import CONFIG_KEYS
from procurement_api.org_save import save as save_org
from procurement_api.replenishment import import_sample
from procurement_api.requisitions import import_documents

SEED_DIR = Path(__file__).resolve().parents[2] / "seed" / "sample"
# Master-data files in load order: each refers to the ones before ("org" is the organisation tree).
MASTER_ORDER = ("processes", "lines", "org", "em-nos")
SEED_USER = "seed-sample"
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


async def _seed_people(db: AsyncSession, seed_dir: Path) -> int:
    """The sample people not stored yet, saved as People saves a batch: every row must pass
    (team and part on the sample tree, tasks, CC inside ``SAMPLE_MAIL_DOMAINS``)."""
    stored = set(await db.scalars(select(Personnel.employee_no)))
    rows = [r for r in _rows(seed_dir, "personnel") if str(r.get("employee_no", "")).strip().upper() not in stored]
    if rows:
        await personnel_save.save(db, rows, [], domains=SAMPLE_MAIL_DOMAINS)
    return len(rows)


async def _seed_contacts(db: AsyncSession, seed_dir: Path) -> int:
    stored = {(c.role, c.employee_no) for c in await db.scalars(select(Contact))}
    added = 0
    for row in _rows(seed_dir, "contacts"):
        if (row["role"], row["employee_no"]) in stored:
            continue
        db.add(Contact(**{k: v for k, v in row.items() if k != "_case"}, updated_by=SEED_USER))
        added += 1
    await db.commit()
    return added


async def _seed_users(db: AsyncSession, seed_dir: Path) -> int:
    """Users with a granted role, as if an admin had granted it, and when they last logged in."""
    stored = set(await db.scalars(select(AppUser.sso_id)))
    now = utcnow()
    added = 0
    for row in _rows(seed_dir, "users"):
        if row["sso_id"] in stored:
            continue
        days = row.get("last_login_days_ago")
        db.add(AppUser(
            sso_id=row["sso_id"], employee_number=row.get("employee_number", ""),
            employee_name=row.get("employee_name", ""), department_name=row.get("department_name", ""),
            role=row.get("role"), role_granted_by=SEED_USER if row.get("role") else None,
            role_granted_at=now if row.get("role") else None,
            last_login_at=None if days is None else now - timedelta(days=days),
        ))
        added += 1
    await db.commit()
    return added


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
    if await _count(db, ReplenishmentDoc) or await _count(db, ItemNote):
        return {}
    docs = {"rules": _rows(seed_dir, "rules"), "substitute-groups": _rows(seed_dir, "substitute-groups")}
    loaded = await import_sample(db, docs, _read(seed_dir, "item-notes"), SEED_USER)
    await db.commit()
    return loaded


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
    result.loaded["personnel"] = await _seed_people(db, seed_dir)
    result.loaded["contacts"] = await _seed_contacts(db, seed_dir)
    result.loaded["users"] = await _seed_users(db, seed_dir)
    result.loaded["config"] = await _seed_config(db, seed_dir)
    result.loaded["requisitions"] = await _seed_requisitions(db, seed_dir)
    result.loaded.update(await _seed_replenishment(db, seed_dir))
    result.loaded["login-events"] = await _seed_login_log(db, seed_dir)
    return result


async def seed_sample(database_url: str, seed_dir: Path = SEED_DIR) -> SeedResult:
    engine = create_engine(database_url)
    try:
        async with create_sessionmaker(engine)() as db:
            return await seed_session(db, seed_dir)
    finally:
        await engine.dispose()

