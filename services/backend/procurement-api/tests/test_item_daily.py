"""Tests for the daily automatic price & interlock refresh scheduler."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

import pytest

from procurement_api import item_status as status_svc
from procurement_api import items as items_svc
from procurement_api.db import Base, create_engine, create_sessionmaker
from procurement_api.directory import OpsflowDirectory
from procurement_api.item_daily import DailyItemRefreshScheduler, DailySchedule
from procurement_api.models import Item
from tests.test_item_status_api import MockOpsflow, _sample_catalog

VN = timezone(timedelta(hours=7))


@pytest.fixture(autouse=True)
def _clear_lookup_misses() -> None:
    items_svc._misses.clear()


@pytest.mark.asyncio
async def test_daily_scheduler_runs_at_scheduled_time_only_for_active_watched(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "daily.db"
    engine = create_engine(f"sqlite+aiosqlite:///{db_path}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sm = create_sessionmaker(engine)

    catalog, interlocks, details = _sample_catalog(3)
    async with sm() as db:
        for row in catalog.values():
            db.add(
                Item(
                    item=row["item"],
                    item_desc=row["item_desc"],
                    catalog_group=row["catalog_group"],
                    maker=row["maker"],
                    model=row["model"],
                    inventory_item_id=row["inventory_item_id"],
                )
            )
        await db.commit()
        await status_svc.watch_codes(db, ["QITEM0001", "QITEM0002"], registered_by="u1")
        await status_svc.unwatch_codes(db, ["QITEM0002"])  # inactive -> must be skipped

    mock = MockOpsflow(catalog=catalog, interlocks=interlocks, details=details)
    directory = OpsflowDirectory("http://opsflow.test", "k", transport=mock.transport())
    state_file = tmp_path / "daily_state.json"

    # 05:59 local -> not due yet
    clock = [datetime(2026, 12, 7, 5, 59, 0, tzinfo=VN).astimezone(UTC)]
    info = status_svc.DailyRefreshInfo()
    sched = DailyItemRefreshScheduler(
        sm,
        directory,
        info,
        DailySchedule(
            enabled=True,
            daily_at="06:00",
            tz_name="Asia/Ho_Chi_Minh",
            min_age_seconds=0.0,
            detail_interval_seconds=0.0,
            state_path=state_file,
            now_fn=lambda: clock[0],
        ),
    )
    assert await sched.tick() is False
    assert mock.calls == []

    # 06:00 local -> due! Runs only for QITEM0001 (active watch)
    clock[0] = datetime(2026, 12, 7, 6, 0, 0, tzinfo=VN).astimezone(UTC)
    assert await sched.tick() is True
    assert info.last_total == 1 and info.last_done == 1 and info.last_failed == 0
    interlock_calls = [c for c in mock.calls if c[0] == "item-interlocks"]
    assert len(interlock_calls) == 1
    assert interlock_calls[0][1]["inventory_item_ids"] == ["1001"]

    # 06:05 same day -> already ran today, does NOT run again
    calls_before = len(mock.calls)
    clock[0] = datetime(2026, 12, 7, 6, 5, 0, tzinfo=VN).astimezone(UTC)
    assert await sched.tick() is False
    assert len(mock.calls) == calls_before

    # Next day 06:00 -> runs again
    clock[0] = datetime(2026, 12, 8, 6, 0, 0, tzinfo=VN).astimezone(UTC)
    assert await sched.tick() is True
    assert len(mock.calls) > calls_before

    await engine.dispose()


@pytest.mark.asyncio
async def test_daily_scheduler_catches_up_once_when_server_starts_after_0600(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "catchup.db"
    engine = create_engine(f"sqlite+aiosqlite:///{db_path}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sm = create_sessionmaker(engine)

    catalog, interlocks, details = _sample_catalog(1)
    async with sm() as db:
        row = catalog["QITEM0001"]
        db.add(
            Item(
                item=row["item"],
                item_desc=row["item_desc"],
                catalog_group=row["catalog_group"],
                maker=row["maker"],
                model=row["model"],
                inventory_item_id=row["inventory_item_id"],
            )
        )
        await db.commit()
        await status_svc.watch_codes(db, ["QITEM0001"], registered_by="u1")

    mock = MockOpsflow(catalog=catalog, interlocks=interlocks, details=details)
    directory = OpsflowDirectory("http://opsflow.test", "k", transport=mock.transport())
    state_file = tmp_path / "daily_state.json"

    # Server starts at 08:30 local (after 06:00) -> catches up once
    t_start = datetime(2026, 12, 7, 8, 30, 0, tzinfo=VN).astimezone(UTC)
    sched1 = DailyItemRefreshScheduler(
        sm,
        directory,
        status_svc.DailyRefreshInfo(),
        DailySchedule(
            enabled=True,
            daily_at="06:00",
            tz_name="Asia/Ho_Chi_Minh",
            min_age_seconds=0.0,
            detail_interval_seconds=0.0,
            state_path=state_file,
            now_fn=lambda: t_start,
        ),
    )
    assert await sched1.tick() is True
    calls_after_first = len(mock.calls)

    # Server restarts at 09:00 same day -> loads persisted state, does NOT re-run
    t_restart = datetime(2026, 12, 7, 9, 0, 0, tzinfo=VN).astimezone(UTC)
    info2 = status_svc.DailyRefreshInfo()
    sched2 = DailyItemRefreshScheduler(
        sm,
        directory,
        info2,
        DailySchedule(
            enabled=True,
            daily_at="06:00",
            tz_name="Asia/Ho_Chi_Minh",
            min_age_seconds=0.0,
            detail_interval_seconds=0.0,
            state_path=state_file,
            now_fn=lambda: t_restart,
        ),
    )
    assert await sched2.tick() is False
    assert len(mock.calls) == calls_after_first
    assert info2.last_done == 1

    await engine.dispose()


@pytest.mark.asyncio
async def test_daily_scheduler_handles_over_200_watched_codes(tmp_path: Path) -> None:
    db_path = tmp_path / "many.db"
    engine = create_engine(f"sqlite+aiosqlite:///{db_path}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sm = create_sessionmaker(engine)

    catalog, interlocks, details = _sample_catalog(250)
    codes = list(catalog.keys())
    async with sm() as db:
        await status_svc.watch_codes(db, codes[:200], registered_by="u1")
        await status_svc.watch_codes(db, codes[200:], registered_by="u1")

    mock = MockOpsflow(catalog=catalog, interlocks=interlocks, details=details)
    directory = OpsflowDirectory("http://opsflow.test", "k", transport=mock.transport())
    t_now = datetime(2026, 12, 7, 7, 0, 0, tzinfo=VN).astimezone(UTC)
    info = status_svc.DailyRefreshInfo()
    sched = DailyItemRefreshScheduler(
        sm,
        directory,
        info,
        DailySchedule(
            enabled=True,
            daily_at="06:00",
            tz_name="Asia/Ho_Chi_Minh",
            min_age_seconds=0.0,
            detail_interval_seconds=0.0,
            now_fn=lambda: t_now,
        ),
    )
    assert await sched.tick() is True
    assert info.last_total == 250
    assert info.last_done == 250
    assert info.last_failed == 0
    lookup_calls = [c for c in mock.calls if c[0] == "item-catalog-lookup"]
    interlock_calls = [c for c in mock.calls if c[0] == "item-interlocks"]
    assert [len(c[1]["item_codes"]) for c in lookup_calls] == [200, 50]
    assert [len(c[1]["inventory_item_ids"]) for c in interlock_calls] == [100, 100, 50]

    await engine.dispose()


@pytest.mark.asyncio
async def test_watched_codes_expire_after_watch_days(tmp_path: Path) -> None:
    from sqlalchemy import update

    from procurement_api.models import ItemWatch

    db_path = tmp_path / "expire.db"
    engine = create_engine(f"sqlite+aiosqlite:///{db_path}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sm = create_sessionmaker(engine)

    now = datetime(2026, 12, 8, 6, 0, 0, tzinfo=UTC)
    async with sm() as db:
        await status_svc.watch_codes(db, ["QITEM0001", "QITEM0002"], registered_by="u1")
        # Backdate QITEM0001 to 31 days ago (expired) and QITEM0002 to 10 days ago (active)
        await db.execute(
            update(ItemWatch)
            .where(ItemWatch.item == "QITEM0001")
            .values(registered_at=now - timedelta(days=31))
        )
        await db.execute(
            update(ItemWatch)
            .where(ItemWatch.item == "QITEM0002")
            .values(registered_at=now - timedelta(days=10))
        )
        await db.commit()

        active = await status_svc.list_active_watched_codes(db, watch_days=30, now=now)
        assert active == ["QITEM0002"]

    await engine.dispose()
