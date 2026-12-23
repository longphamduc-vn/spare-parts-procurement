"""Sync of the EMS PO tracking through ops-workflow (docs/plans/ems-po-tracking-plan.md).

Month blocks of three sources (``po``, ``emergency``, ``issue``), one at a time, a pause between
two. Three kinds of run:
- ``backfill``: every block never loaded well, from the current month back to ``first_month``;
- ``schedule`` (also "Run now"): the current month of every source, the previous month of the
  issues, and the months of the last ``reload_months`` that still hold open lines;
- ``months``: the blocks an Admin picked ("Reload month").
Only one run at a time. An SSO error stops the run (the PC's SSO is needed). A block is read in
date ranges of ``query_days`` days (a whole month is too slow for the real EMS); a range that times
out is read again in two halves, down to one day. The settings are the app setting ``ems-po-sync``.
"""

from __future__ import annotations

import asyncio
import calendar
import logging
import time as clock
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta, timezone, tzinfo
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from procurement_api.db import utcnow
from procurement_api.directory import OpsflowDirectory
from procurement_api.ems_po_store import (
    SOURCE_EMERGENCY,
    SOURCE_ISSUE,
    SOURCE_PO,
    SOURCES,
    BlockOutcome,
    BlockResult,
    record_block,
    store_issue_block,
    store_line_block,
)
from procurement_api.errors import AppError, ConflictError
from procurement_api.models import AppConfig, EmsPoLine, EmsSyncBlock, EmsSyncRun

logger = logging.getLogger("procurement_api.ems_po_sync")

CONFIG_KEY = "ems-po-sync"
# procurement-api gave up waiting for the run / the run's EMS call timed out (ops-workflow).
TIMEOUT_CODES = frozenset({"DIRECTORY_SEARCH_TIMEOUT", "TIMEOUT"})
SCHEDULER_TICK_SECONDS = 60.0

Block = tuple[str, str]  # (source, "YYYY-MM")


@dataclass(frozen=True)
class SyncSettings:
    """The Admin's settings (Settings > EMS sync)."""

    enabled: bool = False
    #: ISO weekdays (1 = Monday) and local times (``HH:MM``) of the scheduled runs.
    weekdays: tuple[int, ...] = (1, 2, 3, 4, 5)
    times: tuple[str, ...] = ("07:30", "13:30")
    #: Months back a scheduled run reloads when they still hold open lines.
    reload_months: int = 12
    #: Oldest month of the first load.
    first_month: str = "2016-01"
    #: Pause between two blocks (EMS load), and block errors in a row that stop a run.
    interval_seconds: float = 3.0
    max_consecutive_errors: int = 3
    #: Days of one EMS query; a month is read in ranges of this many days (31 = the whole month).
    query_days: int = 10


def _invalid(detail: str) -> AppError:
    return AppError(detail, code="CONFIG_INVALID", status_code=422)


def _month(value: Any) -> str:
    raw = str(value or "")
    try:
        datetime.strptime(raw, "%Y-%m")
    except ValueError as exc:
        raise _invalid(f"'{raw}' is not a month (YYYY-MM).") from exc
    return raw


def _times(value: Any) -> tuple[str, ...]:
    out = []
    for raw in value or []:
        try:
            out.append(datetime.strptime(str(raw), "%H:%M").strftime("%H:%M"))
        except ValueError as exc:
            raise _invalid(f"'{raw}' is not a time (HH:MM).") from exc
    return tuple(sorted(set(out)))


def _bounded(value: dict[str, Any], name: str, low: float, high: float, default: float) -> float:
    raw = value.get(name, default)
    if not isinstance(raw, int | float) or isinstance(raw, bool) or not low <= raw <= high:
        raise _invalid(f"{name} must be a number from {low:g} to {high:g}.")
    return float(raw)


def settings_from(value: Any) -> SyncSettings:
    """Settings from the stored value; raises CONFIG_INVALID (422) on a bad one."""
    if value is None:
        return SyncSettings()
    if not isinstance(value, dict):
        raise _invalid("The EMS sync settings must be an object.")
    d = SyncSettings()
    weekdays = tuple(sorted({int(w) for w in value.get("weekdays", d.weekdays) if str(w).isdigit()}))
    if any(not 1 <= w <= 7 for w in weekdays):
        raise _invalid("weekdays are 1 (Monday) to 7 (Sunday).")
    return SyncSettings(
        enabled=bool(value.get("enabled", d.enabled)),
        weekdays=weekdays,
        times=_times(value.get("times", d.times)),
        reload_months=int(_bounded(value, "reload_months", 0, 120, d.reload_months)),
        first_month=_month(value.get("first_month", d.first_month)),
        interval_seconds=_bounded(value, "interval_seconds", 0, 600, d.interval_seconds),
        max_consecutive_errors=int(_bounded(value, "max_consecutive_errors", 1, 50, d.max_consecutive_errors)),
        query_days=int(_bounded(value, "query_days", 1, 31, d.query_days)),
    )


def settings_value(s: SyncSettings) -> dict[str, Any]:
    return {
        "enabled": s.enabled, "weekdays": list(s.weekdays), "times": list(s.times),
        "reload_months": s.reload_months, "first_month": s.first_month,
        "interval_seconds": s.interval_seconds, "max_consecutive_errors": s.max_consecutive_errors,
        "query_days": s.query_days,
    }


async def read_config(db: AsyncSession) -> AppConfig | None:
    return await db.get(AppConfig, CONFIG_KEY)


async def load_settings(db: AsyncSession) -> SyncSettings:
    row = await read_config(db)
    try:
        return settings_from(row.value if row else None)
    except AppError:
        logger.warning("Stored EMS sync settings are invalid; the defaults apply.")
        return SyncSettings()


async def save_settings(db: AsyncSession, version: int | None, value: dict[str, Any], by: str) -> AppConfig:
    """Save after checking the value and the version read (CONFIG_CHANGED on a stale one)."""
    parsed = settings_from(value)
    row = await read_config(db)
    if version != (row.version if row else None):
        raise ConflictError("Someone saved the EMS sync settings since you read them; read them again.",
                            code="CONFIG_CHANGED")
    if row is None:
        row = AppConfig(key=CONFIG_KEY, value=settings_value(parsed), version=1, updated_by=by)
        db.add(row)
    else:
        row.value, row.version, row.updated_by = settings_value(parsed), row.version + 1, by
    await db.commit()
    return row


# --- which blocks ---------------------------------------------------------------------------

def month_of(day: date) -> str:
    return day.strftime("%Y-%m")


def shift_month(month: str, delta: int) -> str:
    year, mon = int(month[:4]), int(month[5:7]) + delta
    year, mon = year + (mon - 1) // 12, (mon - 1) % 12 + 1
    return f"{year:04d}-{mon:02d}"


def months_back(newest: str, oldest: str) -> list[str]:
    """``newest`` down to ``oldest``, both included."""
    out, month = [], newest
    while month >= oldest:
        out.append(month)
        month = shift_month(month, -1)
    return out


def month_range(month: str) -> tuple[str, str]:
    """First and last day of a month as ``yyyyMMdd``."""
    year, mon = int(month[:4]), int(month[5:7])
    last = calendar.monthrange(year, mon)[1]
    return f"{year:04d}{mon:02d}01", f"{year:04d}{mon:02d}{last:02d}"


def month_pieces(month: str, days: int) -> list[tuple[str, str]]:
    """The month's days in ranges of ``days`` days (``yyyyMMdd``), the last one shorter."""
    first, last = month_range(month)
    prefix, end = first[:6], int(last[6:])
    return [(f"{prefix}{start:02d}", f"{prefix}{min(start + days - 1, end):02d}")
            for start in range(1, end + 1, max(1, days))]


def halves(date_from: str, date_to: str) -> tuple[tuple[str, str], tuple[str, str]] | None:
    """A range of one month in two halves; ``None`` for a single day."""
    prefix, start, end = date_from[:6], int(date_from[6:]), int(date_to[6:])
    if start >= end:
        return None
    middle = (start + end) // 2
    return ((date_from, f"{prefix}{middle:02d}"), (f"{prefix}{middle + 1:02d}", date_to))


def backfill_targets(loaded: set[Block], current: str, first: str) -> list[Block]:
    return [(s, m) for m in months_back(current, first) for s in SOURCES if (s, m) not in loaded]


def scheduled_targets(open_months: set[Block], current: str, reload_months: int) -> list[Block]:
    oldest = shift_month(current, -reload_months)
    blocks: list[Block] = [(s, current) for s in SOURCES] + [(SOURCE_ISSUE, shift_month(current, -1))]
    blocks += sorted((b for b in open_months if oldest <= b[1] < current), key=lambda b: b[1], reverse=True)
    return list(dict.fromkeys(blocks))


async def loaded_blocks(db: AsyncSession) -> set[Block]:
    rows = await db.execute(select(EmsSyncBlock.source, EmsSyncBlock.month).where(EmsSyncBlock.ok.is_(True)))
    return {(r[0], r[1]) for r in rows}


async def open_months(db: AsyncSession) -> set[Block]:
    rows = await db.execute(
        select(EmsPoLine.is_emergency, EmsPoLine.block_month)
        .where(EmsPoLine.is_open.is_(True)).group_by(EmsPoLine.is_emergency, EmsPoLine.block_month)
    )
    return {(SOURCE_EMERGENCY if r[0] else SOURCE_PO, r[1]) for r in rows}


# --- the run --------------------------------------------------------------------------------

def resolve_tz(name: str) -> tzinfo:
    """The platform zone; without tzdata (Windows) the plant's +07:00, else UTC (as item_daily)."""
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        if name == "Asia/Ho_Chi_Minh":
            return timezone(timedelta(hours=7))
        logger.warning("Unknown time zone %r; the EMS sync uses UTC.", name)
        return UTC


@dataclass
class RunState:
    running: bool = False
    trigger: str = ""
    run_id: int | None = None
    blocks_total: int = 0
    blocks_done: int = 0
    blocks_failed: int = 0
    current: str = ""
    started_at: str | None = None
    finished_at: str | None = None
    last_error: str = ""
    totals: BlockResult = field(default_factory=BlockResult)


class EmsPoSyncManager:
    """One background run at a time, its progress in memory and its record in ``ems_sync_run``."""

    def __init__(self, sessionmaker: async_sessionmaker[AsyncSession], directory: OpsflowDirectory,
                 tz: tzinfo) -> None:
        self._sessionmaker = sessionmaker
        self._directory = directory
        self.tz = tz
        self.state = RunState()
        self._stop = False
        self._task: asyncio.Task[None] | None = None

    def today(self) -> date:
        return datetime.now(self.tz).date()

    def status(self) -> dict[str, Any]:
        s = self.state
        return {
            "running": s.running, "trigger": s.trigger, "run_id": s.run_id,
            "blocks_total": s.blocks_total, "blocks_done": s.blocks_done, "blocks_failed": s.blocks_failed,
            "current": s.current, "started_at": s.started_at, "finished_at": s.finished_at,
            "last_error": s.last_error, "lines_new": s.totals.new, "lines_changed": s.totals.changed,
            "lines_closed": s.totals.closed,
        }

    async def targets(self, trigger: str, months: list[Block] | None = None) -> list[Block]:
        async with self._sessionmaker() as db:
            settings = await load_settings(db)
            current = month_of(self.today())
            if trigger == "backfill":
                return backfill_targets(await loaded_blocks(db), current, settings.first_month)
            if trigger == "months":
                return list(dict.fromkeys(months or []))
            return scheduled_targets(await open_months(db), current, settings.reload_months)

    async def start(self, trigger: str, by: str = "", months: list[Block] | None = None) -> dict[str, Any]:
        if self.state.running:
            raise ConflictError("The EMS sync is already running.", code="SYNC_ALREADY_RUNNING")
        blocks = await self.targets(trigger, months)
        async with self._sessionmaker() as db:
            settings = await load_settings(db)
            run = EmsSyncRun(trigger=trigger, started_by=by)
            db.add(run)
            await db.commit()
        self.state = RunState(running=True, trigger=trigger, run_id=run.id, blocks_total=len(blocks),
                              started_at=utcnow().isoformat())
        self._stop = False
        self._task = asyncio.create_task(self._run(run.id, blocks, settings))
        return self.status()

    def stop(self) -> dict[str, Any]:
        if self.state.running:
            self._stop = True
        return self.status()

    async def shutdown(self) -> None:
        self._stop = True
        if self._task is not None and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass  # the cancel just asked for
        self.state.running = False

    async def _run(self, run_id: int, blocks: list[Block], settings: SyncSettings) -> None:
        try:
            await self._blocks(blocks, settings)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # the run's record must say why it ended
            logger.warning("EMS sync run %s failed: %s", run_id, exc)
            self.state.last_error = str(exc) or type(exc).__name__
        finally:
            self.state.running = False
            self.state.current = ""
            self.state.finished_at = utcnow().isoformat()
            await self._close_run(run_id)

    async def _blocks(self, blocks: list[Block], settings: SyncSettings) -> None:
        errors = 0
        for idx, block in enumerate(blocks):
            if self._stop:
                break
            self.state.current = f"{block[0]} {block[1]}"
            try:
                await self.load_block(*block, query_days=settings.query_days)
                self.state.blocks_done += 1
                errors = 0
            except AppError as exc:
                self.state.blocks_failed += 1
                self.state.last_error = f"{block[0]} {block[1]}: {exc.detail}"
                if exc.code.startswith("SSO"):
                    self.state.last_error = f"EMS needs the SSO login of the PC ({exc.code}): {exc.detail}"
                    break
                errors += 1
                if errors >= settings.max_consecutive_errors:
                    break
            if idx + 1 < len(blocks) and settings.interval_seconds > 0 and not self._stop:
                await asyncio.sleep(settings.interval_seconds)

    async def _fetch(self, source: str, month: str, query_days: int) -> list[dict[str, Any]]:
        """The block's rows, read in ranges of ``query_days`` days."""
        rows: list[dict[str, Any]] = []
        for date_from, date_to in month_pieces(month, query_days):
            self.state.current = f"{source} {month} ({date_from[6:]}-{date_to[6:]})"
            rows += await self._fetch_range(source, date_from, date_to)
        return rows

    async def _fetch_range(self, source: str, date_from: str, date_to: str) -> list[dict[str, Any]]:
        """One range's rows; a range that times out in two halves, down to one day."""
        try:
            return await self._directory.fetch_month_block(source, date_from, date_to)
        except AppError as exc:
            split = halves(date_from, date_to) if exc.code in TIMEOUT_CODES else None
            if split is None:
                raise
        (first_from, first_to), (second_from, second_to) = split
        first = await self._fetch_range(source, first_from, first_to)
        return first + await self._fetch_range(source, second_from, second_to)

    async def load_block(self, source: str, month: str,
                         query_days: int = SyncSettings.query_days) -> BlockResult:
        """Read one block from EMS and store it; the block record says how it went."""
        started = clock.monotonic()
        try:
            rows = await self._fetch(source, month, query_days)
        except AppError as exc:
            async with self._sessionmaker() as db:
                outcome = BlockOutcome(error=f"{exc.code}: {exc.detail}", seconds=clock.monotonic() - started)
                await record_block(db, source, month, outcome)
                await db.commit()
            raise
        async with self._sessionmaker() as db:
            if source == SOURCE_ISSUE:
                result = await store_issue_block(db, month, rows)
            else:
                result = await store_line_block(db, source, month, rows, self.today())
            await record_block(db, source, month, BlockOutcome(rows=result.rows, seconds=clock.monotonic() - started))
            await db.commit()
        if source != SOURCE_ISSUE:  # the run counts PO lines, not issue transactions
            totals = self.state.totals
            totals.new, totals.changed, totals.closed = (
                totals.new + result.new, totals.changed + result.changed, totals.closed + result.closed)
        return result

    async def _close_run(self, run_id: int) -> None:
        s = self.state
        async with self._sessionmaker() as db:
            run = await db.get(EmsSyncRun, run_id)
            if run is None:
                return
            run.finished_at = utcnow()
            run.blocks_done, run.blocks_failed = s.blocks_done, s.blocks_failed
            run.lines_new, run.lines_changed, run.lines_closed = s.totals.new, s.totals.changed, s.totals.closed
            run.error = s.last_error[:500]
            await db.commit()


# --- the schedule ---------------------------------------------------------------------------

def due_slot(now_local: datetime, settings: SyncSettings) -> datetime | None:
    """The latest scheduled time of today that has passed, None when there is none."""
    if not settings.enabled or now_local.isoweekday() not in settings.weekdays:
        return None
    passed = [t for t in settings.times if time.fromisoformat(t) <= now_local.time()]
    if not passed:
        return None
    return datetime.combine(now_local.date(), time.fromisoformat(passed[-1]), tzinfo=now_local.tzinfo)


async def ran_since(db: AsyncSession, since: datetime) -> bool:
    """Whether a scheduled run started at or after ``since`` (compared in UTC, as stored)."""
    since = since.astimezone(UTC)
    count = await db.scalar(
        select(func.count()).select_from(EmsSyncRun)
        .where(EmsSyncRun.trigger == "schedule", EmsSyncRun.started_at >= since)
    )
    return bool(count)


class EmsPoScheduler:
    """Starts the scheduled run at each slot; a slot missed while the server was off runs once
    when it starts again the same day. A slot that finds a run going waits for the next tick."""

    def __init__(self, manager: EmsPoSyncManager, sessionmaker: async_sessionmaker[AsyncSession]) -> None:
        self._manager = manager
        self._sessionmaker = sessionmaker
        self._task: asyncio.Task[None] | None = None

    async def tick(self) -> bool:
        """Start the scheduled run when a slot is due; whether it started one."""
        if self._manager.state.running:
            return False
        async with self._sessionmaker() as db:
            settings = await load_settings(db)
            slot = due_slot(datetime.now(self._manager.tz), settings)
            if slot is None or await ran_since(db, slot - timedelta(seconds=1)):
                return False
        await self._manager.start("schedule", by="schedule")
        return True

    def start(self) -> None:
        async def _loop() -> None:
            while True:
                try:
                    await self.tick()
                except asyncio.CancelledError:
                    raise
                except Exception:  # a bad tick must not end the schedule
                    logger.exception("EMS sync schedule tick failed")
                await asyncio.sleep(SCHEDULER_TICK_SECONDS)

        self._task = asyncio.create_task(_loop())

    async def shutdown(self) -> None:
        if self._task is not None and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass  # the cancel just asked for
