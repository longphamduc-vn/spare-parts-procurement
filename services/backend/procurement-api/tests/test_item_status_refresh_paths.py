"""refresh_codes failure and skip paths: what each step does when EMS fails or rows are missing."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from procurement_api.directory import OpsflowDirectory
from procurement_api.item_status import RefreshOptions, RefreshSummary, refresh_codes
from procurement_api.models import Base, ItemStatus
from tests.fakes import FakeItemDirectory
from tests.test_item_status_engine import _sample_dir

T0 = datetime(2026, 12, 8, 10, 0, tzinfo=UTC)


@pytest.fixture
async def sessionmaker() -> async_sessionmaker[AsyncSession]:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sm = async_sessionmaker(engine, expire_on_commit=False)
    yield sm
    await engine.dispose()


async def _refresh(
    sm: async_sessionmaker[AsyncSession], fake: FakeItemDirectory, codes: list[str], **kw: Any
) -> RefreshSummary:
    kw.setdefault("min_age_seconds", 0)
    kw.setdefault("detail_interval_seconds", 0)
    kw.setdefault("now_fn", lambda: T0)
    return await refresh_codes(
        sm,
        cast(OpsflowDirectory, fake),
        codes,
        RefreshOptions(**kw),
    )


async def _status(sm: async_sessionmaker[AsyncSession], code: str) -> ItemStatus | None:
    async with sm() as db:
        return await db.get(ItemStatus, code)


def _raise(name: str) -> Any:
    async def fail(*_: Any, **__: Any) -> Any:
        raise RuntimeError(f"{name} down")

    return fail


async def test_stock_status_failure_fails_every_code_and_stops(sessionmaker: async_sessionmaker[AsyncSession]) -> None:
    fake = _sample_dir()
    fake.lookup_items = _raise("stock-status")  # type: ignore[method-assign]
    summary = await _refresh(sessionmaker, fake, ["Q001", "Q002"])
    assert (summary.failed, summary.stock_ok, summary.done, summary.phase) == (2, 0, 0, "")
    assert summary.last_error == "stock-status lookup failed: stock-status down"
    assert summary.not_found == []
    assert fake.calls == []


async def test_unknown_code_is_reported_not_found(sessionmaker: async_sessionmaker[AsyncSession]) -> None:
    summary = await _refresh(sessionmaker, _sample_dir(), ["q001", "Q999", "Q001"])
    assert summary.total == 2
    assert summary.not_found == ["Q999"]
    assert (summary.stock_ok, summary.done, summary.failed) == (1, 1, 0)


async def test_code_without_inventory_id_fails_before_interlocks(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    fake = _sample_dir()
    fake.catalog["Q003"] = {"item": "Q003", "item_desc": "Pin"}
    summary = await _refresh(sessionmaker, fake, ["Q001", "Q003"], include_detail=False)
    assert summary.failed == 1 and summary.done == 1
    assert summary.last_error == "Q003: Missing inventory_item_id"
    st = await _status(sessionmaker, "Q003")
    assert st is not None and st.last_error == "Q003: Missing inventory_item_id"
    assert ("fetch_item_interlocks", ["1001"]) in fake.calls


async def test_interlock_batch_failure_marks_the_step_and_skips_later_steps(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    fake = _sample_dir()
    fake.fetch_item_interlocks = _raise("Interlock")  # type: ignore[method-assign]
    summary = await _refresh(sessionmaker, fake, ["Q001", "Q002"])
    assert (summary.failed, summary.interlock_ok, summary.price_ok, summary.done) == (2, 0, 0, 0)
    assert summary.last_error == "Interlock batch failed: Interlock down"
    st = await _status(sessionmaker, "Q001")
    assert st is not None
    assert json.loads(st.step_errors or "{}") == {"interlock": "Interlock batch failed: Interlock down"}
    assert [c[0] for c in fake.calls] == ["lookup_items"]


async def test_missing_interlock_row_fails_only_that_code(sessionmaker: async_sessionmaker[AsyncSession]) -> None:
    fake = _sample_dir()
    del fake.interlocks["1001"]
    summary = await _refresh(sessionmaker, fake, ["Q001", "Q002"])
    assert summary.failed == 1 and summary.interlock_ok == 1
    assert ("fetch_item_po_prices", ["Q002"]) in fake.calls
    st = await _status(sessionmaker, "Q001")
    assert st is not None and st.last_error == "Q001: No interlock row returned"


async def test_codes_checked_recently_are_skipped(sessionmaker: async_sessionmaker[AsyncSession]) -> None:
    fake = _sample_dir()
    await _refresh(sessionmaker, fake, ["Q001", "Q002"], include_detail=False)
    calls_before = len(fake.calls)
    progress: list[tuple[int, int]] = []
    summary = await _refresh(
        sessionmaker, fake, ["Q001", "Q002"], min_age_seconds=300,
        on_progress=lambda s: progress.append((s.total, s.skipped)),
    )
    assert (summary.total, summary.skipped, summary.done) == (2, 2, 0)
    assert len(fake.calls) == calls_before
    assert progress == [(2, 0), (2, 2)]


async def test_item_detail_stops_after_three_errors_in_a_row(sessionmaker: async_sessionmaker[AsyncSession]) -> None:
    codes = [f"Q10{i}" for i in range(4)]
    fake = FakeItemDirectory(
        catalog={c: {"item": c, "inventory_item_id": f"9{i}"} for i, c in enumerate(codes)},
        interlocks={f"9{i}": {"item": c, "stop_po_flag": "Y"} for i, c in enumerate(codes)},
    )
    fake.fail_detail = True
    summary = await _refresh(sessionmaker, fake, codes)
    assert [c[0] for c in fake.calls].count("fetch_item_detail") == 3
    assert summary.last_error.startswith("Stopped after 3 consecutive item-detail errors")
    assert (summary.failed, summary.done, summary.phase) == (3, 1, "")
    st = await _status(sessionmaker, "Q100")
    assert st is not None and json.loads(st.step_errors or "{}")["detail"] == "Q100: item-detail error"
