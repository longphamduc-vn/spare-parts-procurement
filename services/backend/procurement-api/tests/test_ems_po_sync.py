"""EMS PO sync: settings, which blocks, storing blocks, the run and the schedule (values invented)."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from datetime import date, datetime, timedelta, timezone
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from procurement_api import ems_po_sync as s
from procurement_api.db import create_engine, create_sessionmaker
from procurement_api.errors import AppError
from procurement_api.models import EmsIssue, EmsPoChange, EmsPoLine, EmsSyncBlock, EmsSyncRun

TZ = timezone(timedelta(hours=7))


def po_row(wo: str, **extra: str) -> dict[str, str]:
    row = {"wo_no": wo, "prv_no": f"Q-{wo}", "po_no": "PA-1", "item": "QTEST0001", "request_qty": "4",
           "po_qty": "4", "receiving_qty": "0", "po_cancel_flag": "N", "budget_dept_code": "60001",
           "request_date": "20260105101010000"}
    return {**row, **extra}


class FakeDirectory:
    """Rows by (source, date_from); errors by (source, date_from)."""

    def __init__(self) -> None:
        self.rows: dict[tuple[str, str], list[dict[str, Any]]] = {}
        self.errors: dict[tuple[str, str], AppError] = {}
        self.calls: list[tuple[str, str, str]] = []

    async def fetch_month_block(self, source: str, date_from: str, date_to: str) -> list[dict[str, Any]]:
        self.calls.append((source, date_from, date_to))
        if (source, date_from) in self.errors:
            raise self.errors[(source, date_from)]
        return list(self.rows.get((source, date_from), []))


@pytest.fixture
async def sm(migrated: str) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_engine(migrated)
    yield create_sessionmaker(engine)
    await engine.dispose()


def manager(sm: async_sessionmaker[AsyncSession], directory: FakeDirectory) -> s.EmsPoSyncManager:
    return s.EmsPoSyncManager(sm, directory, TZ)  # type: ignore[arg-type]


async def save(sm: async_sessionmaker[AsyncSession], **value: Any) -> None:
    async with sm() as db:
        await s.save_settings(db, None, {"interval_seconds": 0, **value}, "boss01")


async def finish(m: s.EmsPoSyncManager) -> dict[str, Any]:
    for _ in range(500):
        if not m.state.running:
            return m.status()
        await asyncio.sleep(0.01)
    raise AssertionError("the run did not finish")


def test_settings_are_checked() -> None:
    assert s.settings_from(None) == s.SyncSettings()
    got = s.settings_from({"weekdays": [5, 1, 1], "times": ["13:30", "7:05"], "first_month": "2020-02"})
    assert (got.weekdays, got.times, got.first_month) == ((1, 5), ("07:05", "13:30"), "2020-02")
    assert s.settings_from({"query_days": 7}).query_days == 7
    for bad in ({"times": ["25:00"]}, {"weekdays": [8]}, {"first_month": "2020"}, {"reload_months": -1},
                {"query_days": 0}, {"query_days": 32}):
        with pytest.raises(AppError) as err:
            s.settings_from(bad)
        assert err.value.code == "CONFIG_INVALID"


def test_months_and_targets() -> None:
    assert s.shift_month("2026-01", -1) == "2025-12" and s.shift_month("2025-12", 1) == "2026-01"
    assert s.months_back("2026-02", "2025-12") == ["2026-02", "2026-01", "2025-12"]
    assert s.month_range("2024-02") == ("20240201", "20240229")
    assert s.month_pieces("2024-02", 10) == [("20240201", "20240210"), ("20240211", "20240220"),
                                             ("20240221", "20240229")]
    assert s.month_pieces("2024-02", 31) == [("20240201", "20240229")]
    assert s.halves("20240201", "20240210") == (("20240201", "20240205"), ("20240206", "20240210"))
    assert s.halves("20240207", "20240207") is None
    loaded = {("po", "2026-02"), ("issue", "2026-01")}
    assert s.backfill_targets(loaded, "2026-02", "2026-01") == [
        ("emergency", "2026-02"), ("issue", "2026-02"), ("po", "2026-01"), ("emergency", "2026-01")]
    open_months = {("po", "2025-06"), ("emergency", "2026-01"), ("po", "2020-01")}
    assert s.scheduled_targets(open_months, "2026-02", 12) == [
        ("po", "2026-02"), ("emergency", "2026-02"), ("issue", "2026-02"), ("issue", "2026-01"),
        ("emergency", "2026-01"), ("po", "2025-06")]


def test_due_slot() -> None:
    on = s.SyncSettings(enabled=True, weekdays=(1, 2, 3, 4, 5), times=("07:30", "13:30"))
    monday_noon = datetime(2026, 3, 9, 12, 0, tzinfo=TZ)
    assert s.due_slot(monday_noon, on) == datetime(2026, 3, 9, 7, 30, tzinfo=TZ)
    assert s.due_slot(datetime(2026, 3, 9, 7, 0, tzinfo=TZ), on) is None
    assert s.due_slot(datetime(2026, 3, 8, 12, 0, tzinfo=TZ), on) is None  # Sunday
    assert s.due_slot(monday_noon, s.SyncSettings(enabled=False)) is None


async def test_backfill_stores_lines_issues_and_blocks(sm: async_sessionmaker[AsyncSession]) -> None:
    current = s.month_of(datetime.now(TZ).date())
    first_day = s.month_range(current)[0]
    directory = FakeDirectory()
    directory.rows[("po", first_day)] = [po_row("WO-1"), po_row("WO-2", receiving_qty="4", po_cancel_flag="Y")]
    directory.rows[("emergency", first_day)] = [
        {"wo_no": "WO-3", "prv_no": "", "item": "QTEST0003", "request_qty": "2", "po_no": "PA-3",
         "receiving_qty": "2", "issue_qty": "2"}]
    directory.rows[("issue", first_day)] = [
        {"transaction_id": "T1", "item": "QTEST0001", "issue_qty": "1", "unit_price": "9.5", "po_no": "PA-1",
         "issue_date": "20260110000000000"}]
    await save(sm, first_month=current)
    m = manager(sm, directory)
    await m.start("backfill", by="boss01")
    done = await finish(m)
    assert (done["blocks_done"], done["blocks_failed"], done["lines_new"]) == (3, 0, 3)
    async with sm() as db:
        lines = {ln.wo_no: ln for ln in await db.scalars(select(EmsPoLine))}
        assert (lines["WO-1"].status, lines["WO-1"].is_open) == ("ORDERED", True)
        assert (lines["WO-2"].status, lines["WO-2"].is_open) == ("RECEIVED", False)
        assert lines["WO-3"].is_emergency and lines["WO-3"].status == "RECEIVED"
        assert (await db.get(EmsIssue, "T1")).unit_price == 9.5  # type: ignore[union-attr]
        blocks = list(await db.scalars(select(EmsSyncBlock)))
        assert {(b.source, b.ok, b.rows) for b in blocks} == {("po", True, 2), ("emergency", True, 1), ("issue", True, 1)}
        run = (await db.scalars(select(EmsSyncRun))).one()
        assert (run.trigger, run.blocks_done, run.lines_new, run.finished_at is not None) == ("backfill", 3, 3, True)
    m2 = manager(sm, directory)
    assert await m2.targets("backfill") == []


async def test_reload_logs_changes_and_closes_lines(sm: async_sessionmaker[AsyncSession]) -> None:
    month = "2026-01"
    directory = FakeDirectory()
    directory.rows[("po", "20260101")] = [po_row("WO-1")]
    m = manager(sm, directory)
    await m.load_block("po", month)
    directory.rows[("po", "20260101")] = [po_row("WO-1", receiving_qty="4", delivery_confirm_date="20260120")]
    result = await m.load_block("po", month)
    assert (result.new, result.changed, result.closed) == (0, 1, 1)
    async with sm() as db:
        changes = {(c.field, c.old, c.new) for c in await db.scalars(select(EmsPoChange))}
        assert ("status", "ORDERED", "RECEIVED") in changes and ("receiving_qty", "0.0", "4.0") in changes
        assert ("delivery_confirm_date", "", "2026-01-20") in changes


async def test_a_block_is_read_in_ranges_of_query_days(sm: async_sessionmaker[AsyncSession]) -> None:
    directory = FakeDirectory()
    await manager(sm, directory).load_block("po", "2026-02", query_days=10)
    assert [c[1:] for c in directory.calls] == [
        ("20260201", "20260210"), ("20260211", "20260220"), ("20260221", "20260228")]


async def test_a_range_that_times_out_is_halved_down_to_one_day(sm: async_sessionmaker[AsyncSession]) -> None:
    class SlowEms(FakeDirectory):
        """EMS answers in time for at most 8 days; one day always times out."""

        async def fetch_month_block(self, source: str, date_from: str, date_to: str) -> list[dict[str, Any]]:
            self.calls.append((source, date_from, date_to))
            if int(date_to[6:]) - int(date_from[6:]) >= 8:
                raise AppError("slow", code="TIMEOUT", status_code=502)  # the run's EMS call timed out
            return [po_row(f"WO-{date_from}")]

    directory = SlowEms()
    result = await manager(sm, directory).load_block("po", "2026-01", query_days=31)
    assert [c[1:] for c in directory.calls] == [
        ("20260101", "20260131"), ("20260101", "20260116"), ("20260101", "20260108"),
        ("20260109", "20260116"), ("20260117", "20260131"), ("20260117", "20260124"),
        ("20260125", "20260131")]
    assert result.rows == 4

    class DeadDay(FakeDirectory):
        async def fetch_month_block(self, source: str, date_from: str, date_to: str) -> list[dict[str, Any]]:
            self.calls.append((source, date_from, date_to))
            raise AppError("slow", code="TIMEOUT", status_code=502)

    dead = DeadDay()
    with pytest.raises(AppError):
        await manager(sm, dead).load_block("po", "2026-01", query_days=2)
    assert [c[1:] for c in dead.calls] == [("20260101", "20260102"), ("20260101", "20260101")]


async def test_an_sso_error_stops_the_run_and_marks_the_block(sm: async_sessionmaker[AsyncSession]) -> None:
    directory = FakeDirectory()
    directory.errors[("po", "20260101")] = AppError("nobody logged in", code="SSO_NOT_LOGGED_IN", status_code=502)
    m = manager(sm, directory)
    await m.start("months", months=[("po", "2026-01"), ("issue", "2026-01")])
    done = await finish(m)
    assert (done["blocks_done"], done["blocks_failed"]) == (0, 1)
    assert "SSO" in done["last_error"]
    assert [c[0] for c in directory.calls] == ["po"]
    async with sm() as db:
        block = await db.get(EmsSyncBlock, ("po", "2026-01"))
        assert block is not None and not block.ok and block.error.startswith("SSO_NOT_LOGGED_IN")


async def test_one_run_at_a_time(sm: async_sessionmaker[AsyncSession]) -> None:
    m = manager(sm, FakeDirectory())
    m.state.running = True
    with pytest.raises(AppError) as err:
        await m.start("schedule")
    assert err.value.code == "SYNC_ALREADY_RUNNING"


async def test_scheduler_runs_a_due_slot_once(sm: async_sessionmaker[AsyncSession]) -> None:
    await save(sm, enabled=True, weekdays=[1, 2, 3, 4, 5, 6, 7], times=["00:00"])
    m = manager(sm, FakeDirectory())
    scheduler = s.EmsPoScheduler(m, sm)
    assert await scheduler.tick() is True
    await finish(m)
    assert await scheduler.tick() is False
    async with sm() as db:
        assert [r.trigger for r in await db.scalars(select(EmsSyncRun))] == ["schedule"]


def test_today_is_local() -> None:
    m = s.EmsPoSyncManager(None, None, TZ)  # type: ignore[arg-type]
    assert isinstance(m.today(), date)
