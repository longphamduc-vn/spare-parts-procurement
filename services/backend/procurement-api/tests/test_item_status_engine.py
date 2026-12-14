"""Unit tests for Package B: Directory wrappers + ItemStatus 5-step refresh engine."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import cast

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from procurement_api.directory import OpsflowDirectory
from procurement_api.item_status import (
    RefreshOptions,
    parse_step_errors,
    refresh_codes,
    refresh_detail,
)
from procurement_api.models import Base, ItemStatus, ItemStatusHistory
from tests.fakes import FakeItemDirectory


@pytest.fixture
async def sessionmaker() -> async_sessionmaker[AsyncSession]:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sm = async_sessionmaker(engine, expire_on_commit=False)
    yield sm
    await engine.dispose()


def _sample_dir() -> FakeItemDirectory:
    return FakeItemDirectory(
        catalog={
            "Q001": {
                "item": "Q001",
                "item_desc": "Bearing",
                "catalog_group": "MECH",
                "maker": "NSK",
                "model": "6204",
                "inventory_item_id": "1001",
                "uom": "EA",
                "fdm_url": "https://fdm/Q001",
                "buy_item_type": "Local",
                "red_flag": "N",
                "ref_price": 10.5,
                "ref_price_repair": 4.0,
                "ref_price_reuse": 2.0,
                "stock_onhand_qty": 5,
                "stock_allocated_qty": 1,
                "stock_available_qty": 4,
                "stock_transfer_qty": 2,
                "stock_repair_request_qty": 0,
                "stock_wait_repair_qty": 1,
            },
            "Q002": {
                "item": "Q002",
                "item_desc": "Sensor",
                "catalog_group": "ELEC",
                "maker": "MAKER-18",
                "model": "E2E",
                "inventory_item_id": "1002",
                "red_flag": "Y",
                "ref_price": 25.0,
                "stock_onhand_qty": 0,
                "stock_allocated_qty": 0,
                "stock_available_qty": 0,
            },
        },
        interlocks={
            "1001": {
                "item": "Q001",
                "stop_po_flag": "N",
                "disuse_inventory_flag": "N",
                "aging_flag": "N",
                "unit_price_status_code": "UP001",
                "unit_price_flag": "N",
                "transfer_flag": "N",
                "transfer_qty": 0,
                "wait_repair_flag": "N",
                "wait_repair_qty": 0,
                "po_opt_target_flag": "N",
                "quality_mgt_target_flag": "Y",
                "item_status_code": "Active",
            },
            "1002": {
                "item": "Q002",
                "stop_po_flag": "Y",
                "disuse_inventory_flag": "N",
                "aging_flag": "N",
                "unit_price_status_code": "UP005",
                "unit_price_flag": "Y",
                "transfer_flag": "N",
                "transfer_qty": 0,
                "wait_repair_flag": "N",
                "wait_repair_qty": 0,
                "po_opt_target_flag": "N",
                "quality_mgt_target_flag": "N",
                "item_status_code": "Active",
            },
        },
        prices={
            "Q001": {
                "item": "Q001",
                "unit_price_po_usd": 12.3,
                "site_columns": {"usdS01": 11.0, "usdS05": 12.3, "lcaS01": 15000},
                "lowest_unit_price": 11.0,
                "lowest_unit_price_org": "S01",
                "unit_price_gap_pct": 11.8,
            },
            "Q002": {
                "item": "Q002",
                "unit_price_po_usd": None,
                "lowest_unit_price": None,
                "lowest_unit_price_org": "",
                "unit_price_gap_pct": None,
            },
        },
        targets={
            "Q001": {"item": "Q001", "min_order_qty": 5, "lead_time_days": 14},
            "Q002": {"item": "Q002", "min_order_qty": 1, "lead_time_days": 30},
        },
        details={
            "1001": {
                "item": "Q001",
                "stop_po": "",
                "stop_po_desc": "",
                "stop_po_requestor": "alice",
                "stop_po_implemented_at": "2025-01-01",
                "unit_price_po": 12.34,
                "vendor_name": "ACME",
                "request_qty": 3,
                "po_standby_qty": 1,
                "po_remained_qty": 2,
            },
            "1002": {
                "item": "Q002",
                "stop_po": "Unused code for 2 years",
                "stop_po_desc": "Replacement: Q999",
                "stop_po_requestor": "bob",
                "stop_po_implemented_at": "2026-01-15",
                "unit_price_po": 24.5,
                "vendor_name": "MAKER-18",
                "request_qty": 0,
                "po_standby_qty": 0,
                "po_remained_qty": 0,
            },
        },
    )


async def test_refresh_codes_5_step_order_and_selective_detail(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    fake = _sample_dir()
    t0 = datetime(2026, 12, 8, 10, 0, tzinfo=UTC)
    summary = await refresh_codes(
        sessionmaker,
        cast(OpsflowDirectory, fake),
        ["Q001", "Q002"],
        RefreshOptions(min_age_seconds=0, detail_interval_seconds=0, now_fn=lambda: t0),
    )
    assert summary.stock_ok == 2
    assert summary.interlock_ok == 2
    assert summary.price_ok == 2
    assert summary.target_ok == 2
    # Only Q002 has stop_po=Y with empty stop_po_reason -> only 1002 gets item-detail
    assert summary.detail_ok == 1
    call_names = [c[0] for c in fake.calls]
    assert call_names == [
        "lookup_items",
        "fetch_item_interlocks",
        "fetch_item_po_prices",
        "fetch_item_targets",
        "fetch_item_detail",
    ]
    assert fake.calls[-1] == ("fetch_item_detail", "1002")

    async with sessionmaker() as db:
        st1 = await db.get(ItemStatus, "Q001")
        st2 = await db.get(ItemStatus, "Q002")
        assert st1 is not None and st2 is not None
        assert st1.quality_mgt_target is True
        assert st1.unit_price_po == 12.3
        assert json.loads(st1.price_by_site) == {"S01": 11.0, "S05": 12.3}
        assert st1.min_order_qty == 5.0
        assert st1.lead_time_days == 14.0
        assert st1.stock_transfer_qty == 2.0
        assert (st1.onhand_qty, st1.allocated_qty, st1.available_qty) == (5.0, 1.0, 4.0)
        assert st2.stop_po_reason == "Unused code for 2 years"
        assert st2.stop_po_desc == "Replacement: Q999"
        assert st2.stop_po_requestor == "bob"
        assert st2.unit_price_po_exact == 24.5

        hist = (await db.execute(select(ItemStatusHistory))).scalars().all()
        hist_fields = {h.field for h in hist}
        # Stock fields must NOT be in history
        assert "onhand_qty" not in hist_fields
        assert "quality_mgt_target" in hist_fields
        assert "unit_price_po" in hist_fields
        assert "lead_time_days" in hist_fields


async def test_price_and_target_errors_do_not_abort_pipeline(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    fake = _sample_dir()
    fake.fail_prices = True
    fake.fail_targets = True
    summary = await refresh_codes(
        sessionmaker,
        cast(OpsflowDirectory, fake),
        ["Q001"],
        RefreshOptions(min_age_seconds=0, detail_interval_seconds=0),
    )
    assert summary.stock_ok == 1
    assert summary.interlock_ok == 1
    assert summary.price_ok == 0
    assert summary.target_ok == 0
    assert summary.failed == 1
    assert "target-stock detail" in summary.last_error or "price-by-site" in summary.last_error


async def test_refresh_detail_respects_cache_and_force(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    fake = _sample_dir()
    t0 = datetime(2026, 12, 8, 10, 0, tzinfo=UTC)
    st = await refresh_detail(
        sessionmaker, cast(OpsflowDirectory, fake), "Q001", now_fn=lambda: t0
    )
    assert st is not None
    assert st.vendor_name == "ACME"
    detail_calls_before = sum(1 for c in fake.calls if c[0] == "fetch_item_detail")
    assert detail_calls_before == 1

    # Within 5 min without force -> cached
    t1 = t0 + timedelta(seconds=60)
    await refresh_detail(
        sessionmaker, cast(OpsflowDirectory, fake), "Q001", force=False, now_fn=lambda: t1
    )
    assert sum(1 for c in fake.calls if c[0] == "fetch_item_detail") == 1

    # Within 5 min WITH force (>30s) -> calls EMS
    await refresh_detail(
        sessionmaker, cast(OpsflowDirectory, fake), "Q001", force=True, now_fn=lambda: t1
    )
    assert sum(1 for c in fake.calls if c[0] == "fetch_item_detail") == 2

    # Within 30s WITH force -> cached
    t2 = t1 + timedelta(seconds=10)
    await refresh_detail(
        sessionmaker, cast(OpsflowDirectory, fake), "Q001", force=True, now_fn=lambda: t2
    )
    assert sum(1 for c in fake.calls if c[0] == "fetch_item_detail") == 2


async def test_qdae70594_4_batch_steps_no_stop_po_and_price_by_site_roundtrip(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    """Case 1 & 6: Full 4 batch steps (0 item-detail when no Stop PO) + price_by_site JSON roundtrip."""
    fake = FakeItemDirectory(
        catalog={
            "QDAE70594": {
                "item": "QDAE70594",
                "item_desc": "LED Lamp ** LV-ICFV-040-H29-SW",
                "catalog_group": "Q4.LED Lamp",
                "maker": "MAKER-38",
                "model": "LV-ICFV-040-H29-SW",
                "inventory_item_id": "3468281",
                "uom": "EA",
                "ref_price": 536.065,
                "stock_onhand_qty": 0,
                "stock_allocated_qty": 0,
                "stock_available_qty": 0,
            }
        },
        interlocks={
            "3468281": {
                "item": "QDAE70594",
                "stop_po_flag": "N",
                "disuse_inventory_flag": "N",
                "aging_flag": "N",
                "unit_price_status_code": "UP001",
                "unit_price_flag": "N",
                "item_status_code": "Active",
            }
        },
        prices={
            "QDAE70594": {
                "item": "QDAE70594",
                "unit_price_po_usd": 532.4,
                "site_columns": {"usdS01": 577.9, "usdS02": 577.9, "usdS05": 532.4},
                "lowest_unit_price": 577.9,
                "lowest_unit_price_org": "S02",
                "unit_price_gap_pct": 8.5,
            }
        },
        targets={
            "QDAE70594": {"item": "QDAE70594", "min_order_qty": None, "lead_time_days": 30},
        },
        details={
            "3468281": {"item": "QDAE70594", "unit_price_po": 532.44},
        },
    )
    summary = await refresh_codes(
        sessionmaker,
        cast(OpsflowDirectory, fake),
        ["QDAE70594"],
        RefreshOptions(min_age_seconds=0, detail_interval_seconds=0),
    )
    assert summary.stock_ok == 1
    assert summary.interlock_ok == 1
    assert summary.price_ok == 1
    assert summary.target_ok == 1
    assert summary.detail_ok == 0
    assert [c[0] for c in fake.calls] == [
        "lookup_items",
        "fetch_item_interlocks",
        "fetch_item_po_prices",
        "fetch_item_targets",
    ]
    async with sessionmaker() as db:
        st = await db.get(ItemStatus, "QDAE70594")
        assert st is not None
        assert st.unit_price_po == 532.4
        assert json.loads(st.price_by_site) == {"S01": 577.9, "S02": 577.9, "S05": 532.4}


async def test_batching_150_codes_splits_100_plus_50(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    """Case 2: 150 codes -> stock-status 1 batch (200), interlock/price-by-site/target-stock detail each 2 batches (100 + 50)."""
    codes = [f"Q{i:04d}" for i in range(150)]
    catalog = {
        c: {"item": c, "inventory_item_id": str(10000 + i)} for i, c in enumerate(codes)
    }
    interlocks = {
        str(10000 + i): {"item": c, "stop_po_flag": "N", "unit_price_status_code": "UP001"}
        for i, c in enumerate(codes)
    }
    prices = {c: {"item": c, "unit_price_po_usd": 10.0} for c in codes}
    targets = {c: {"item": c, "min_order_qty": 1, "lead_time_days": 7} for c in codes}
    fake = FakeItemDirectory(
        catalog=catalog, interlocks=interlocks, prices=prices, targets=targets
    )
    summary = await refresh_codes(
        sessionmaker,
        cast(OpsflowDirectory, fake),
        codes,
        RefreshOptions(min_age_seconds=0, detail_interval_seconds=0),
    )
    assert summary.stock_ok == 150
    assert summary.interlock_ok == 150
    assert summary.price_ok == 150
    assert summary.target_ok == 150
    assert [c[0] for c in fake.calls].count("lookup_items") == 1
    assert [c[0] for c in fake.calls].count("fetch_item_interlocks") == 2
    assert [c[0] for c in fake.calls].count("fetch_item_po_prices") == 2
    assert [c[0] for c in fake.calls].count("fetch_item_targets") == 2


async def test_stop_po_transition_and_reactivated(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    """Case 3 & 4: stop_po N->Y calls item-detail once; re-run calls 0; re-activated calls 0."""
    fake = FakeItemDirectory(
        catalog={
            "QCAD20056": {"item": "QCAD20056", "inventory_item_id": "2863114"},
            "QCAK72273": {"item": "QCAK72273", "inventory_item_id": "9555552"},
        },
        interlocks={
            "2863114": {"item": "QCAD20056", "stop_po_flag": "Y", "unit_price_status_code": "UP005"},
            "9555552": {"item": "QCAK72273", "stop_po_flag": "N", "unit_price_status_code": "UP001"},
        },
        prices={"QCAD20056": {"item": "QCAD20056"}, "QCAK72273": {"item": "QCAK72273"}},
        targets={"QCAD20056": {"item": "QCAD20056"}, "QCAK72273": {"item": "QCAK72273"}},
        details={
            "2863114": {
                "item": "QCAD20056",
                "stop_po": "Stop Production",
                "stop_po_desc": "AltModel:CDQ2YA32-30DCMZ",
                "stop_po_requestor": "****",
                "stop_po_implemented_at": "20180925040831000",
            },
            "9555552": {
                "item": "QCAK72273",
                "stop_po": "",
                "stop_po_requestor": "kim",
            },
        },
    )
    t0 = datetime(2026, 12, 8, 10, 0, tzinfo=UTC)
    s1 = await refresh_codes(
        sessionmaker,
        cast(OpsflowDirectory, fake),
        ["QCAD20056", "QCAK72273"],
        RefreshOptions(min_age_seconds=0, detail_interval_seconds=0, now_fn=lambda: t0),
    )
    assert s1.detail_ok == 1
    assert [c for c in fake.calls if c[0] == "fetch_item_detail"] == [
        ("fetch_item_detail", "2863114")
    ]
    async with sessionmaker() as db:
        st_stop = await db.get(ItemStatus, "QCAD20056")
        st_react = await db.get(ItemStatus, "QCAK72273")
        assert st_stop is not None and st_stop.stop_po is True
        assert st_stop.stop_po_reason == "Stop Production"
        assert st_react is not None and st_react.stop_po is False

    # Re-run: stop_po_reason already populated -> 0 item-detail calls
    fake.calls.clear()
    t1 = t0 + timedelta(minutes=10)
    s2 = await refresh_codes(
        sessionmaker,
        cast(OpsflowDirectory, fake),
        ["QCAD20056", "QCAK72273"],
        RefreshOptions(min_age_seconds=0, detail_interval_seconds=0, now_fn=lambda: t1),
    )
    assert s2.detail_ok == 0
    assert [c for c in fake.calls if c[0] == "fetch_item_detail"] == []


async def test_price_by_site_error_preserves_interlock_and_records_history(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    """Case 5 & 8: price-by-site error still saves interlock; changing unit_price_po logs 1 row, stock logs 0."""
    fake = _sample_dir()
    fake.fail_prices = True
    t0 = datetime(2026, 12, 8, 10, 0, tzinfo=UTC)
    s1 = await refresh_codes(
        sessionmaker,
        cast(OpsflowDirectory, fake),
        ["Q001"],
        RefreshOptions(min_age_seconds=0, detail_interval_seconds=0, now_fn=lambda: t0),
    )
    assert s1.interlock_ok == 1
    assert s1.price_ok == 0
    assert s1.failed == 1
    assert "price-by-site" in s1.last_error
    async with sessionmaker() as db:
        st = await db.get(ItemStatus, "Q001")
        assert st is not None
        assert st.unit_price_status_code == "UP001"
        assert st.quality_mgt_target is True

    # Now enable prices, change unit_price_po and stock on second run
    fake.fail_prices = False
    t1 = t0 + timedelta(minutes=10)
    await refresh_codes(
        sessionmaker,
        cast(OpsflowDirectory, fake),
        ["Q001"],
        RefreshOptions(min_age_seconds=0, detail_interval_seconds=0, now_fn=lambda: t1),
    )
    fake.prices["Q001"]["unit_price_po_usd"] = 99.9
    fake.catalog["Q001"]["stock_onhand_qty"] = 50
    t2 = t1 + timedelta(minutes=10)
    await refresh_codes(
        sessionmaker,
        cast(OpsflowDirectory, fake),
        ["Q001"],
        RefreshOptions(min_age_seconds=0, detail_interval_seconds=0, now_fn=lambda: t2),
    )
    async with sessionmaker() as db:
        hist = (await db.execute(select(ItemStatusHistory))).scalars().all()
        price_rows = [h for h in hist if h.field == "unit_price_po" and h.new_value == "99.9"]
        stock_rows = [h for h in hist if h.field in ("onhand_qty", "allocated_qty", "available_qty")]
        assert len(price_rows) == 1
        assert len(stock_rows) == 0
        st = await db.get(ItemStatus, "Q001")
        assert st is not None and st.onhand_qty == 50.0


async def test_progress_done_counts_only_finished_codes_and_reports_phase(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    fake = _sample_dir()
    snapshots: list[tuple[str, int, int, int]] = []
    summary = await refresh_codes(
        sessionmaker,
        cast(OpsflowDirectory, fake),
        ["Q001", "Q002"],
        RefreshOptions(min_age_seconds=0, detail_interval_seconds=0, on_progress=lambda s: snapshots.append((s.phase, s.done, s.failed, s.total))),
    )
    phases = [p for p, *_ in snapshots]
    for step in ("stock", "interlock", "price", "target", "detail"):
        assert step in phases
    # No code is done before the batch steps end; Q002 (waiting for item-detail) is not done in the detail step.
    assert all(done == 0 for p, done, _, _ in snapshots if p in ("stock", "interlock", "price", "target"))
    assert ("detail", 1, 0, 2) in snapshots
    assert all(done + failed <= total for _, done, failed, total in snapshots)
    assert (summary.phase, summary.done, summary.failed) == ("", 2, 0)


async def test_stop_po_y_to_n_calls_item_detail_once_and_clears_reason(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    """B1: When stop_po flips Y->N, item-detail detail runs once and clears stop_po_reason."""
    async with sessionmaker() as db:
        db.add(
            ItemStatus(
                item="Q001",
                stop_po=True,
                stop_po_reason="Old stop reason",
                checked_at=datetime(2026, 1, 1, tzinfo=UTC),
            )
        )
        await db.commit()

    directory = _sample_dir()
    directory.interlocks["1001"] = {"inventory_item_id": "1001", "item": "Q001", "stop_po_flag": "N"}
    directory.details = {"1001": {"item": "Q001", "stop_po_reason": ""}}
    summary = await refresh_codes(
        sessionmaker,
        cast(OpsflowDirectory, directory),
        ["Q001"],
        RefreshOptions(min_age_seconds=0, detail_interval_seconds=0),
    )
    assert summary.detail_ok == 1

    async with sessionmaker() as db:
        st = (await db.execute(select(ItemStatus).where(ItemStatus.item == "Q001"))).scalar_one()
        assert st.stop_po is False
        assert st.stop_po_reason == ""


async def test_price_by_site_error_sets_step_errors_price_and_clears_on_success(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    """B2: price-by-site failure sets step_errors['price']; next successful run clears it."""
    fake = _sample_dir()
    fake.fail_prices = True
    await refresh_codes(
        sessionmaker,
        cast(OpsflowDirectory, fake),
        ["Q001"],
        RefreshOptions(min_age_seconds=0, detail_interval_seconds=0),
    )
    async with sessionmaker() as db:
        st = (await db.execute(select(ItemStatus).where(ItemStatus.item == "Q001"))).scalar_one()
        errs = parse_step_errors(st.step_errors)
        assert "price" in errs
        assert "price-by-site" in errs["price"]

    fake.fail_prices = False
    await refresh_codes(
        sessionmaker,
        cast(OpsflowDirectory, fake),
        ["Q001"],
        RefreshOptions(min_age_seconds=0, detail_interval_seconds=0),
    )
    async with sessionmaker() as db:
        st = (await db.execute(select(ItemStatus).where(ItemStatus.item == "Q001"))).scalar_one()
        assert parse_step_errors(st.step_errors) == {}
