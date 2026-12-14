"""Daily automatic refresh scheduler for watched Q-codes (docs/qcode-lookup-plan.md, section 4.2).

Runs once per day at ``PROCUREMENT_API_PRICE_DAILY_AT`` (default ``06:00`` in ``PLATFORM_TIMEZONE``)
when ``PROCUREMENT_API_PRICE_DAILY_ENABLED=true``. Persists ``last_run_at`` in a small JSON file
so a server that restarts after the scheduled time catches up once that day without duplicating.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta, timezone, tzinfo
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from procurement_api import item_status as status_svc
from procurement_api import run_context
from procurement_api.directory import OpsflowDirectory

logger = logging.getLogger("procurement_api.item_daily")


def _resolve_tz(tz_name: str) -> tzinfo:
    try:
        return ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        if tz_name == "Asia/Ho_Chi_Minh":
            return timezone(timedelta(hours=7))
        return UTC


def parse_hhmm(value: str) -> time:
    parts = value.strip().split(":")
    if len(parts) != 2:
        return time(6, 0)
    try:
        hour = max(0, min(23, int(parts[0])))
        minute = max(0, min(59, int(parts[1])))
        return time(hour, minute)
    except ValueError:
        return time(6, 0)


def _utcnow() -> datetime:
    return datetime.now(UTC)


@dataclass
class DailySchedule:
    """When and how the daily refresh runs (settings ``PROCUREMENT_API_PRICE_DAILY_*``)."""

    enabled: bool = False
    daily_at: str = "06:00"
    tz_name: str = "Asia/Ho_Chi_Minh"
    min_age_seconds: float = 300.0
    detail_interval_seconds: float = 3.0
    interlock_batch_size: int = 100
    watch_days: int = 30
    #: JSON file keeping the last run, so a restart after the time does not run twice.
    state_path: Path | None = None
    now_fn: Callable[[], datetime] = field(default=_utcnow)
    poll_seconds: float = 60.0


class DailyItemRefreshScheduler:
    """Runs ``refresh_codes(..., reason='daily')`` once per local day for active watched items."""

    def __init__(
        self,
        sessionmaker: async_sessionmaker[AsyncSession],
        directory: OpsflowDirectory,
        info: status_svc.DailyRefreshInfo,
        schedule: DailySchedule | None = None,
    ) -> None:
        sch = schedule or DailySchedule()
        self._sessionmaker = sessionmaker
        self._directory = directory
        self.info = info
        self._enabled = sch.enabled
        self._target_time = parse_hhmm(sch.daily_at)
        self._tz = _resolve_tz(sch.tz_name)
        self._min_age = sch.min_age_seconds
        self._detail_interval = sch.detail_interval_seconds
        self._batch_size = sch.interlock_batch_size
        self._watch_days = sch.watch_days
        self._state_path = sch.state_path
        self._now_fn = sch.now_fn
        self._poll_seconds = sch.poll_seconds
        self._task: asyncio.Task[None] | None = None
        self._last_run_local_date: date | None = None

        self.info.enabled = sch.enabled
        self.info.daily_at = sch.daily_at
        self.info.timezone = sch.tz_name
        self._load_state()

    def _load_state(self) -> None:
        if self._state_path is None or not self._state_path.exists():
            return
        try:
            raw = json.loads(self._state_path.read_text(encoding="utf-8"))
            iso = raw.get("last_run_at")
            if isinstance(iso, str) and iso:
                dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=UTC)
                self._last_run_local_date = dt.astimezone(self._tz).date()
                self.info.last_run_at = dt.isoformat()
                self.info.last_total = int(raw.get("last_total", 0))
                self.info.last_done = int(raw.get("last_done", 0))
                self.info.last_failed = int(raw.get("last_failed", 0))
                self.info.last_skipped = int(raw.get("last_skipped", 0))
                self.info.last_error = str(raw.get("last_error", ""))
        except Exception:
            logger.warning("Failed to load daily refresh state from %s", self._state_path)

    def _save_state(self) -> None:
        if self._state_path is None:
            return
        try:
            self._state_path.parent.mkdir(parents=True, exist_ok=True)
            self._state_path.write_text(
                json.dumps(
                    {
                        "last_run_at": self.info.last_run_at,
                        "last_total": self.info.last_total,
                        "last_done": self.info.last_done,
                        "last_failed": self.info.last_failed,
                        "last_skipped": self.info.last_skipped,
                        "last_error": self.info.last_error,
                    }
                ),
                encoding="utf-8",
            )
        except Exception:
            logger.warning("Failed to save daily refresh state to %s", self._state_path)

    def is_due(self, now_utc: datetime) -> bool:
        """True if today's scheduled time has passed and we have not run today yet."""
        if not self._enabled:
            return False
        local_now = now_utc.astimezone(self._tz)
        if self._last_run_local_date == local_now.date():
            return False
        return local_now.time() >= self._target_time

    async def tick(self) -> bool:
        """Check clock and run the daily refresh if due. Returns True if a run executed."""
        now_utc = self._now_fn()
        if now_utc.tzinfo is None:
            now_utc = now_utc.replace(tzinfo=UTC)
        if self.info.running or not self.is_due(now_utc):
            return False

        self.info.running = True
        try:
            async with self._sessionmaker() as db:
                codes = await status_svc.list_active_watched_codes(
                    db, watch_days=self._watch_days, now=now_utc
                )

            if codes:
                summary = await status_svc.refresh_codes(
                    self._sessionmaker,
                    self._directory,
                    codes,
                    status_svc.RefreshOptions(
                        reason="daily",
                        min_age_seconds=self._min_age,
                        detail_interval_seconds=self._detail_interval,
                        interlock_batch_size=self._batch_size,
                        now_fn=self._now_fn,
                    ),
                )
            else:
                summary = status_svc.RefreshSummary()

            local_now = now_utc.astimezone(self._tz)
            self._last_run_local_date = local_now.date()
            self.info.last_run_at = now_utc.isoformat()
            self.info.last_total = summary.total
            self.info.last_done = summary.done
            self.info.last_failed = summary.failed
            self.info.last_skipped = summary.skipped
            self.info.last_error = summary.last_error
            self._save_state()
            return True
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.exception("Daily item refresh failed")
            self.info.last_error = str(exc)
            return False
        finally:
            self.info.running = False

    def start(self) -> None:
        if not self._enabled or self._task is not None:
            return

        async def _loop() -> None:
            # Runs it starts are the server's own: no user, this action.
            run_context.set_context(run_context.RunContext(action="Daily price & interlock refresh"))
            while True:
                await self.tick()
                await asyncio.sleep(self._poll_seconds)

        self._task = asyncio.create_task(_loop(), name="item_daily_refresh")

    async def shutdown(self) -> None:
        if self._task is not None and not self._task.done():
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
        self._task = None
