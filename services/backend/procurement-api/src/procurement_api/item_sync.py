"""Crawl of the EMS item catalogue through ops-workflow, started by hand (nothing runs by itself).

See ``docs/item-catalog-sync-plan.md`` (sections 2-6):
- Step 1 (``refresh_categories``): the EMS category list via ``item-category-list``, upserted
  into ``item_category``.
- Step 2 (the crawl job): the categories chosen (``selected``), those not crawled for
  ``stale_hours`` or that failed (``stale``), or every one (``all``), one by one through
  ``item-category-items``, upserting ``item`` in batches of 1,000 rows (no rows are deleted).
  Excluded categories are skipped by ``stale`` and ``all``.
- Only one job at a time (409 ``SYNC_ALREADY_RUNNING``); stopping finishes the current category;
  ``max_consecutive_errors`` category errors in a row stop the job.
- The crawl settings (``CrawlSettings``) are the app setting ``item-crawl``, over the env defaults.
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from typing import Any, Literal

from sqlalchemy import case, select
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from procurement_api.auth.sessions import as_utc
from procurement_api.db import utcnow
from procurement_api.directory import OpsflowDirectory
from procurement_api.errors import AppError, ConflictError
from procurement_api.models import AppConfig, Item, ItemCategory

logger = logging.getLogger("procurement_api.item_sync")

UPSERT_BATCH_SIZE = 1000
CRAWL_CONFIG_KEY = "item-crawl"

SyncPhase = Literal["idle", "categories", "items"]
CrawlMode = Literal["selected", "stale", "all"]


@dataclass(frozen=True)
class CrawlSettings:
    """How the crawl runs; an admin changes them in Settings > Items (app setting ``item-crawl``)."""

    #: Pause between two categories (EMS load).
    interval_seconds: float = 3.0
    #: Rows EMS returns at most for one category (0 = no known limit): a category that reaches it
    #: is marked "maybe truncated".
    row_cap: int = 0
    #: A category crawled longer ago than this is stale.
    stale_hours: int = 24
    #: Category errors in a row that stop the job.
    max_consecutive_errors: int = 3
    #: Category codes the stale / all crawls skip (a chosen category is still crawled).
    excluded: tuple[str, ...] = ()


#: name -> (smallest, largest) accepted value.
CRAWL_LIMITS: dict[str, tuple[float, float]] = {
    "interval_seconds": (0, 60),
    "row_cap": (0, 1_000_000),
    "stale_hours": (1, 24 * 90),
    "max_consecutive_errors": (1, 50),
}


def _crawl_invalid(detail: str) -> AppError:
    return AppError(detail, code="CONFIG_INVALID", status_code=422)


def _crawl_number(value: dict[str, Any], name: str, low: float, high: float, strict: bool) -> float | int | None:
    """One numeric setting, clamped to its range; None when it is missing or (not strict) wrong."""
    raw = value.get(name)
    if raw is None:
        return None
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        if strict:
            raise _crawl_invalid(f"'{name}' must be a number.")
        return None
    if strict and not low <= raw <= high:
        raise _crawl_invalid(f"'{name}' must be between {low:g} and {high:g}.")
    clamped = min(high, max(low, raw))
    return float(clamped) if name == "interval_seconds" else int(clamped)


def _crawl_excluded(raw_list: Any, strict: bool) -> tuple[str, ...] | None:
    """The excluded category codes, upper case and once each; None when (not strict) wrong."""
    if not isinstance(raw_list, list) or not all(isinstance(c, str) for c in raw_list):
        if strict:
            raise _crawl_invalid("'excluded' must be a list of category codes.")
        return None
    return tuple(dict.fromkeys(c.strip().upper() for c in raw_list if c.strip()))


def crawl_settings_from(value: Any, defaults: CrawlSettings, *, strict: bool = False) -> CrawlSettings:
    """Settings from a stored ``item-crawl`` value over ``defaults``.

    ``strict`` (on save): a wrong type or a value out of range is refused; otherwise it is clamped
    or ignored, so a bad stored value never stops a crawl.
    """
    if value is None:
        return defaults
    if not isinstance(value, dict):
        if strict:
            raise _crawl_invalid("The crawl settings must be an object.")
        return defaults
    out: dict[str, Any] = {}
    for name, (low, high) in CRAWL_LIMITS.items():
        number = _crawl_number(value, name, low, high, strict)
        if number is not None:
            out[name] = number
    if "excluded" in value:
        excluded = _crawl_excluded(value["excluded"], strict)
        if excluded is not None:
            out["excluded"] = excluded
    return replace(defaults, **out)


def crawl_settings_value(settings: CrawlSettings) -> dict[str, Any]:
    """The stored form of the settings (the app setting ``item-crawl``)."""
    return {
        "interval_seconds": settings.interval_seconds,
        "row_cap": settings.row_cap,
        "stale_hours": settings.stale_hours,
        "max_consecutive_errors": settings.max_consecutive_errors,
        "excluded": list(settings.excluded),
    }


async def load_crawl_settings(db: AsyncSession, defaults: CrawlSettings) -> CrawlSettings:
    row = await db.get(AppConfig, CRAWL_CONFIG_KEY)
    return crawl_settings_from(row.value if row else None, defaults)


async def read_crawl_config(db: AsyncSession) -> AppConfig | None:
    return await db.get(AppConfig, CRAWL_CONFIG_KEY)


async def save_crawl_settings(
    db: AsyncSession, defaults: CrawlSettings, version: int | None, value: Any, saved_by: str
) -> tuple[CrawlSettings, AppConfig]:
    """Save the crawl settings; ``version`` is the one read (null when never saved)."""
    crawl = crawl_settings_from(value, defaults, strict=True)
    row = await db.get(AppConfig, CRAWL_CONFIG_KEY)
    current = row.version if row else None
    if version != current:
        raise ConflictError("Someone saved the crawl settings since you read them; read them again.",
                            code="CONFIG_CHANGED", extra={"current_version": current})
    stored = crawl_settings_value(crawl)
    if row is None:
        row = AppConfig(key=CRAWL_CONFIG_KEY, value=stored, version=1, updated_by=saved_by)
        db.add(row)
    else:
        row.value = stored
        row.version += 1
        row.updated_by = saved_by
        row.updated_at = utcnow()
    await db.commit()
    return crawl, row


def _text(row: dict[str, Any], key: str, size: int | None = None) -> str:
    value = row.get(key)
    out = "" if value is None else str(value).strip()
    return out[:size] if size else out


async def _upsert_items_batch(db: AsyncSession, rows: list[dict[str, Any]]) -> None:
    """Dialect-aware batch upsert into ``item`` (adds new codes, updates 6 fields, never deletes)."""
    if not rows:
        return
    dialect = db.bind.dialect.name if db.bind is not None else "sqlite"
    for offset in range(0, len(rows), UPSERT_BATCH_SIZE):
        chunk = rows[offset : offset + UPSERT_BATCH_SIZE]
        stmt: Any = (
            postgresql.insert(Item).values(chunk)
            if dialect == "postgresql"
            else sqlite.insert(Item).values(chunk)
        )
        stmt = stmt.on_conflict_do_update(
            index_elements=[Item.item],
            set_={
                "item_desc": stmt.excluded.item_desc,
                "catalog_group": stmt.excluded.catalog_group,
                "category_code": stmt.excluded.category_code,
                "maker": stmt.excluded.maker,
                "model": stmt.excluded.model,
                "inventory_item_id": stmt.excluded.inventory_item_id,
                "updated_at": stmt.excluded.updated_at,
            },
        )
        await db.execute(stmt)


async def list_categories(db: AsyncSession) -> list[ItemCategory]:
    """Categories ordered by EMS ``unique_no`` (blank last), then ``code``."""
    order = (
        case((ItemCategory.unique_no == "", 1), else_=0),
        ItemCategory.unique_no,
        ItemCategory.code,
    )
    rows = await db.scalars(select(ItemCategory).order_by(*order))
    return list(rows)


async def refresh_categories(db: AsyncSession, directory: OpsflowDirectory) -> list[ItemCategory]:
    """Step 1: the EMS category list, upserted (a category EMS no longer lists is kept)."""
    raw_categories = await directory.list_item_categories()
    now = utcnow()
    seen: dict[str, dict[str, str]] = {}
    for row in raw_categories:
        code = _text(row, "code", 50).upper()
        if not code or code in seen:
            continue
        seen[code] = {
            "description": _text(row, "description", 200),
            "catalog_group_id": _text(row, "catalog_group_id", 50),
            "unique_no": _text(row, "unique_no", 20),
        }
    existing = {c.code: c for c in await db.scalars(select(ItemCategory))}
    for code, vals in seen.items():
        cat = existing.get(code)
        if cat is None:
            db.add(ItemCategory(code=code, created_at=now, updated_at=now, **vals))
        else:
            cat.description = vals["description"]
            cat.catalog_group_id = vals["catalog_group_id"]
            cat.unique_no = vals["unique_no"]
            cat.updated_at = now
    await db.commit()
    return await list_categories(db)


def crawl_targets(
    categories: list[ItemCategory], mode: CrawlMode, chosen: list[str], crawl: CrawlSettings
) -> list[ItemCategory]:
    """The categories a crawl visits, in the list's order."""
    if mode == "selected":
        wanted = {c.strip().upper() for c in chosen}
        return [c for c in categories if c.code in wanted]
    excluded = set(crawl.excluded)
    candidates = [c for c in categories if c.code not in excluded]
    if mode == "all":
        return candidates
    cutoff = utcnow() - timedelta(hours=crawl.stale_hours)
    return [c for c in candidates
            if c.last_synced_at is None or bool(c.last_error) or as_utc(c.last_synced_at) < cutoff]


def _item_rows(raw_items: list[dict[str, Any]], category_code: str, ts: datetime) -> list[dict[str, Any]]:
    """The item rows of one category answer, one per code (the last row of a code wins)."""
    dedup: dict[str, dict[str, Any]] = {}
    for row in raw_items:
        code = _text(row, "item", 50).upper()
        if not code:
            continue
        dedup[code] = {
            "item": code,
            "item_desc": _text(row, "item_desc"),
            "catalog_group": _text(row, "catalog_group", 200),
            "category_code": category_code,
            "maker": _text(row, "maker", 200),
            "model": _text(row, "model", 200),
            "inventory_item_id": _text(row, "inventory_item_id", 50),
            "created_at": ts,
            "updated_at": ts,
        }
    return list(dedup.values())


async def _store_category_items(
    sessionmaker: async_sessionmaker[AsyncSession],
    category_code: str,
    batch: list[dict[str, Any]],
    ts: datetime,
    row_cap: int,
) -> None:
    async with sessionmaker() as db:
        await _upsert_items_batch(db, batch)
        stored_cat = await db.get(ItemCategory, category_code)
        if stored_cat is not None:
            stored_cat.item_count = len(batch)
            stored_cat.last_synced_at = ts
            stored_cat.last_error = ""
            stored_cat.maybe_truncated = bool(row_cap > 0 and len(batch) >= row_cap)
            stored_cat.updated_at = ts
        await db.commit()


async def _store_category_error(
    sessionmaker: async_sessionmaker[AsyncSession], category_code: str, msg: str
) -> None:
    async with sessionmaker() as db:
        stored_cat = await db.get(ItemCategory, category_code)
        if stored_cat is not None:
            stored_cat.last_error = msg[:1000]
            stored_cat.updated_at = utcnow()
        await db.commit()


class ItemSyncManager:
    """In-memory state and single background asyncio task for item catalog synchronization."""

    def __init__(self) -> None:
        self.running: bool = False
        self.phase: SyncPhase = "idle"
        self.categories_total: int = 0
        self.categories_done: int = 0
        self.categories_failed: int = 0
        self.current_category: str = ""
        self.items_upserted: int = 0
        self.started_at: str | None = None
        self.finished_at: str | None = None
        self.last_error: str = ""
        self._stop_requested: bool = False
        self._task: asyncio.Task[None] | None = None

    def status(self) -> dict[str, Any]:
        return {
            "running": self.running,
            "phase": self.phase,
            "categories_total": self.categories_total,
            "categories_done": self.categories_done,
            "categories_failed": self.categories_failed,
            "current_category": self.current_category,
            "items_upserted": self.items_upserted,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "last_error": self.last_error,
        }

    def start(
        self,
        sessionmaker: async_sessionmaker[AsyncSession],
        directory: OpsflowDirectory,
        *,
        crawl: CrawlSettings,
        mode: CrawlMode = "all",
        category_codes: list[str] | None = None,
        refresh_first: bool = False,
    ) -> dict[str, Any]:
        if self.running:
            raise AppError(
                "Item catalog sync is already running.",
                code="SYNC_ALREADY_RUNNING",
                status_code=409,
            )
        self.running = True
        self.phase = "categories" if refresh_first else "items"
        self.categories_total = 0
        self.categories_done = 0
        self.categories_failed = 0
        self.current_category = ""
        self.items_upserted = 0
        self.started_at = utcnow().isoformat()
        self.finished_at = None
        self.last_error = ""
        self._stop_requested = False
        self._task = asyncio.create_task(
            self._run_job(
                sessionmaker,
                directory,
                crawl=crawl,
                mode=mode,
                category_codes=list(category_codes or []),
                refresh_first=refresh_first,
            )
        )
        return self.status()

    def stop(self) -> dict[str, Any]:
        if self.running:
            self._stop_requested = True
        return self.status()

    async def shutdown(self) -> None:
        self._stop_requested = True
        if self._task is not None and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass  # the cancel just asked for
        self.running = False
        self.phase = "idle"
        self.current_category = ""

    async def _run_job(
        self,
        sessionmaker: async_sessionmaker[AsyncSession],
        directory: OpsflowDirectory,
        *,
        crawl: CrawlSettings,
        mode: CrawlMode,
        category_codes: list[str],
        refresh_first: bool,
    ) -> None:
        try:
            async with sessionmaker() as db:
                categories = await (refresh_categories(db, directory) if refresh_first else list_categories(db))
            if self._stop_requested:
                return
            targets = crawl_targets(categories, mode, category_codes, crawl)
            self.phase = "items"
            self.categories_total = len(targets)
            await self._crawl(sessionmaker, directory, targets, crawl)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            msg = str(exc) or type(exc).__name__
            logger.warning("Item sync failed during phase %s: %s", self.phase, msg)
            self.last_error = msg
        finally:
            self.running = False
            self.phase = "idle"
            self.current_category = ""
            self.finished_at = utcnow().isoformat()

    async def _crawl(
        self,
        sessionmaker: async_sessionmaker[AsyncSession],
        directory: OpsflowDirectory,
        targets: list[ItemCategory],
        crawl: CrawlSettings,
    ) -> None:
        """Each category in turn, a pause between two; stops on a stop request or after
        ``max_consecutive_errors`` failures in a row."""
        consecutive_errors = 0
        for idx, cat in enumerate(targets):
            if self._stop_requested:
                break
            self.current_category = cat.code
            try:
                raw_items = await directory.fetch_category_items(cat.code)
                ts = utcnow()
                batch = _item_rows(raw_items, cat.code, ts)
                await _store_category_items(sessionmaker, cat.code, batch, ts, crawl.row_cap)
                self.items_upserted += len(batch)
                self.categories_done += 1
                consecutive_errors = 0
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                msg = str(exc) or type(exc).__name__
                logger.warning("Item sync failed for category %s: %s", cat.code, msg)
                await _store_category_error(sessionmaker, cat.code, msg)
                self.categories_failed += 1
                self.last_error = f"{cat.code}: {msg}"
                consecutive_errors += 1
                if consecutive_errors >= crawl.max_consecutive_errors:
                    self.last_error = (
                        f"Stopped after {crawl.max_consecutive_errors} consecutive category errors "
                        f"(last: {cat.code}: {msg})"
                    )
                    break

            if not self._stop_requested and idx + 1 < len(targets) and crawl.interval_seconds > 0:
                await asyncio.sleep(crawl.interval_seconds)
