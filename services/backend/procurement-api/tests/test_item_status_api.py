"""Tests for item_status, item_status_history, item_watch, refresh service, and API routes."""

from __future__ import annotations

import json
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
import requests
from ems_auth import EmsUser, LoginError
from fastapi.testclient import TestClient

from procurement_api import item_status as status_svc
from procurement_api import items as items_svc
from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.db import Base, create_engine, create_sessionmaker
from procurement_api.directory import OpsflowDirectory
from procurement_api.models import Item
from procurement_api.settings import AuthSettings, Settings
from tests.fakes import SimSso, sso_login

USERS = {
    "boss01": EmsUser("boss01", "1", "VH000001", "Boss", "D1", "Maintenance", "20001"),
    "alice01": EmsUser("alice01", "2", "VH000002", "Alice", "D1", "Maintenance", "20001"),
}


class MockOpsflow:
    """Mock ops-workflow handling item-catalog-lookup, item-interlocks, and item-detail."""

    def __init__(
        self,
        catalog: dict[str, dict[str, str]] | None = None,
        interlocks: dict[str, dict[str, Any]] | None = None,
        details: dict[str, dict[str, Any]] | None = None,
        fail_detail_ids: set[str] | None = None,
    ) -> None:
        self.catalog = dict(catalog or {})
        self.interlocks = dict(interlocks or {})
        self.details = dict(details or {})
        self.prices: dict[str, dict[str, Any]] = {
            c: {
                "item": c,
                "unit_price_po_usd": "100",
                "lowest_unit_price": "95.5",
                "price_reg_status": "Registered",
            }
            for c in self.catalog
        }
        self.fail_detail_ids = set(fail_detail_ids or set())
        self.buyers: list[dict[str, Any]] = []
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self._runs: dict[str, tuple[str, list[dict[str, Any]]]] = {}
        self._seq = 0

    def transport(self) -> httpx.MockTransport:
        def handler(request: httpx.Request) -> httpx.Response:
            path = request.url.path
            if request.method == "POST" and path.startswith("/api/v1/workflows/") and path.endswith("/runs"):
                wf = path.split("/")[4]
                body = json.loads(request.content.decode("utf-8"))
                inputs = body.get("inputs", {})
                self.calls.append((wf, inputs))
                self._seq += 1
                run_id = f"run_{self._seq}"

                if wf == "item-catalog-lookup":
                    codes = inputs.get("item_codes", [])
                    rows = [self.catalog[c] for c in codes if c in self.catalog]
                    self._runs[run_id] = ("ems_items", rows)
                    return httpx.Response(200, json={"run_id": run_id, "status": "success"})

                if wf == "item-interlocks":
                    inv_ids = inputs.get("inventory_item_ids", [])
                    rows = [self.interlocks[i] for i in inv_ids if i in self.interlocks]
                    self._runs[run_id] = ("ems_item_interlocks", rows)
                    return httpx.Response(200, json={"run_id": run_id, "status": "success"})

                if wf == "item-detail":
                    inv_id = str(inputs.get("inventory_item_id", ""))
                    if inv_id in self.fail_detail_ids:
                        return httpx.Response(200, json={"run_id": run_id, "status": "failed"})
                    row = self.details.get(inv_id)
                    rows = [row] if row else []
                    self._runs[run_id] = ("ems_item_detail", rows)
                    return httpx.Response(200, json={"run_id": run_id, "status": "success"})

                if wf == "item-po-price":
                    codes = inputs.get("item_codes", [])
                    rows = [self.prices[c] for c in codes if c in self.prices]
                    self._runs[run_id] = ("ems_item_po_price", rows)
                    return httpx.Response(200, json={"run_id": run_id, "status": "success"})

                if wf == "item-buyer":
                    codes = inputs.get("item_codes", [])
                    rows = [r for r in self.buyers if any(str(r["item"]).startswith(c) for c in codes)]
                    self._runs[run_id] = ("ems_item_buyer", rows)
                    return httpx.Response(200, json={"run_id": run_id, "status": "success"})

                if wf == "item-target":
                    self._runs[run_id] = ("ems_item_targets", [])
                    return httpx.Response(200, json={"run_id": run_id, "status": "success"})

                return httpx.Response(404, json={"detail": f"Unknown workflow {wf}"})

            if request.method == "GET" and path.endswith("/result"):
                run_id = path.split("/")[4]
                dataset, rows = self._runs[run_id]
                return httpx.Response(200, json={dataset: rows})

            if request.method == "GET" and path.endswith("/steps"):
                return httpx.Response(
                    200,
                    json=[{"step_id": "fetch_detail", "status": "failed", "error": {"message": "EMS 500"}}],
                )

            return httpx.Response(404, json={"detail": f"Unexpected {request.method} {path}"})

        return httpx.MockTransport(handler)


def _sample_catalog(n: int) -> tuple[dict[str, dict[str, str]], dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
    catalog: dict[str, dict[str, str]] = {}
    interlocks: dict[str, dict[str, Any]] = {}
    details: dict[str, dict[str, Any]] = {}
    for i in range(1, n + 1):
        code = f"QITEM{i:04d}"
        inv_id = str(1000 + i)
        catalog[code] = {
            "item": code,
            "item_desc": f"Part {i}",
            "catalog_group": "Q4.Test",
            "maker": "MAKER-03" if i % 2 == 1 else "MAKER-42",
            "model": f"M-{i}",
            "ref_price": "95.5",
            "inventory_item_id": inv_id,
        }
        interlocks[inv_id] = {
            "item": code,
            "inventory_item_id": inv_id,
            "stop_po_flag": "N",
            "disuse_inventory_flag": "N",
            "aging_flag": "N",
            "unit_price_status_code": "UP001",
            "unit_price_flag": "Y",
            "transfer_flag": "N",
            "transfer_qty": "0",
            "wait_repair_flag": "N",
            "wait_repair_qty": "0",
            "po_opt_target_flag": "N",
            "item_status_code": "Active",
        }
        details[inv_id] = {
            "item": code,
            "stop_po": "N",
            "stop_po_desc": "",
            "price_reg_status": "Registered",
            "unit_price_po": "100",
            "unit_price_sp": "95.5",
            "alternate_item": "",
            "min_order_qty": "1",
            "buy_item_type": "Individual",
            "vendor_name": "ACME",
            "request_qty": "0",
            "po_standby_qty": "0",
            "po_remained_qty": "0",
            "onhand_qty": "5",
            "allocated_qty": "1",
            "available_qty": "4",
            "uom": "EA",
            "fdm_url": "",
            "hold_reason": "",
        }
    return catalog, interlocks, details


@pytest.fixture(autouse=True)
def _clear_lookup_misses() -> None:
    items_svc._misses.clear()


def _make_client(
    tmp_path: Path,
    mock: MockOpsflow,
    *,
    min_age: float = 0.0,
    detail_interval: float = 0.0,
) -> TestClient:
    db_path = tmp_path / "test.db"
    settings = Settings(
        database_url=f"sqlite+aiosqlite:///{db_path}",
        auth=AuthSettings(),
        super_admins=("boss01",),
        price_min_age_seconds=min_age,
        price_detail_interval_seconds=detail_interval,
    )

    def fake_ems(_s: requests.Session, _a: AuthSettings, sso_id: str) -> EmsUser:
        user = USERS.get(sso_id.lower())
        if not user:
            raise LoginError("EMS_USER_NOT_FOUND", "Unknown user", status_code=401)
        return user

    auth = Authenticator(settings.auth, sso=SimSso(), ems=fake_ems)
    directory = OpsflowDirectory("http://opsflow.test", "k", transport=mock.transport())
    app = create_app(settings=settings, authenticator=auth, directory=directory)
    return TestClient(app)


def _login(client: TestClient, sso_id: str) -> dict[str, str]:
    r = sso_login(client, sso_id)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def _wait_job(client: TestClient, headers: dict[str, str], job_id: str) -> dict[str, Any]:
    for _ in range(100):
        r = client.get(f"/api/v1/items/status/refresh/{job_id}", headers=headers)
        assert r.status_code == 200, r.text
        data = r.json()
        if not data["running"]:
            return data
        time.sleep(0.02)
    raise AssertionError("Refresh job did not finish in time")


@pytest.mark.asyncio
async def test_refresh_history_rules_min_age_and_normalization(tmp_path: Path) -> None:
    """Covers: first history, no-change, N->Y with previous_checked_at, 100.0==100, min_age, interlock-only."""
    db_path = tmp_path / "unit.db"
    engine = create_engine(f"sqlite+aiosqlite:///{db_path}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sm = create_sessionmaker(engine)

    catalog, interlocks, details = _sample_catalog(2)
    mock = MockOpsflow(catalog=catalog, interlocks=interlocks, details=details)
    directory = OpsflowDirectory("http://opsflow.test", "k", transport=mock.transport())

    t0 = datetime(2026, 12, 7, 6, 0, 0, tzinfo=UTC)
    clock = [t0]

    # 1. First refresh -> writes 'first' history rows
    s1 = await status_svc.refresh_codes(
        sm,
        directory,
        ["QITEM0001"],
        status_svc.RefreshOptions(reason="manual", min_age_seconds=300.0, detail_interval_seconds=0.0, now_fn=lambda: clock[0]),
    )
    assert s1.done == 1 and s1.skipped == 0 and s1.failed == 0
    async with sm() as db:
        hist1, total1 = await status_svc.list_history(db, "QITEM0001")
    assert total1 > 0
    assert all(h.source == "first" and h.old_value == "" for h in hist1)

    # 2. Refresh within 5 minutes -> skipped, NO new EMS calls
    calls_before = len(mock.calls)
    clock[0] = t0 + timedelta(seconds=120)
    s2 = await status_svc.refresh_codes(
        sm,
        directory,
        ["QITEM0001"],
        status_svc.RefreshOptions(reason="manual", min_age_seconds=300.0, detail_interval_seconds=0.0, now_fn=lambda: clock[0]),
    )
    assert s2.skipped == 1 and s2.done == 0
    assert len(mock.calls) == calls_before

    # 3. Refresh after 10 minutes with NO changes (and 100.0 vs 100) -> 0 new history rows
    clock[0] = t0 + timedelta(minutes=10)
    mock.prices["QITEM0001"]["unit_price_po_usd"] = "100.00"
    mock.prices["QITEM0001"]["lowest_unit_price"] = "95.50"
    s3 = await status_svc.refresh_codes(
        sm,
        directory,
        ["QITEM0001"],
        status_svc.RefreshOptions(reason="manual", min_age_seconds=300.0, detail_interval_seconds=0.0, now_fn=lambda: clock[0]),
    )
    assert s3.done == 1
    async with sm() as db:
        _, total3 = await status_svc.list_history(db, "QITEM0001")
    assert total3 == total1

    # 4. Interlock-only refresh (include_detail=False) with stop_po N->Y:
    #    records exactly 1 row for stop_po with previous_checked_at == t0 + 10m,
    #    and does NOT touch item-detail fields even if mock.details changed.
    t4 = t0 + timedelta(minutes=20)
    clock[0] = t4
    mock.interlocks["1001"]["stop_po_flag"] = "Y"
    mock.details["1001"]["unit_price_po"] = "999"  # must NOT be fetched or logged
    s4 = await status_svc.refresh_codes(
        sm,
        directory,
        ["QITEM0001"],
        status_svc.RefreshOptions(reason="daily", min_age_seconds=300.0, detail_interval_seconds=0.0, include_detail=False, now_fn=lambda: clock[0]),
    )
    assert s4.done == 1
    async with sm() as db:
        hist4, total4 = await status_svc.list_history(db, "QITEM0001")
        st = await status_svc.get_status(db, "QITEM0001")
    assert total4 == total1 + 1
    newest = hist4[0]
    assert newest.field == "stop_po"
    assert newest.old_value == "false"
    assert newest.new_value == "true"
    assert newest.source == "daily"
    assert newest.changed_at.replace(tzinfo=UTC) == t4
    assert newest.previous_checked_at is not None
    assert newest.previous_checked_at.replace(tzinfo=UTC) == t0 + timedelta(minutes=10)
    assert st is not None and st.unit_price_po == 100.0

    await engine.dispose()


@pytest.mark.asyncio
async def test_item_detail_stop_po_does_not_overwrite_interlock_stop_po(tmp_path: Path) -> None:
    """Interlock N + item-detail Y run twice -> stop_po=False, stop_po_detail=True, no spurious history."""
    db_path = tmp_path / "stop_po_sep.db"
    engine = create_engine(f"sqlite+aiosqlite:///{db_path}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sm = create_sessionmaker(engine)

    catalog, interlocks, details = _sample_catalog(1)
    interlocks["1001"]["stop_po_flag"] = "N"
    details["1001"]["stop_po"] = "Y"
    details["1001"]["stop_po_desc"] = "item-detail hold"
    mock = MockOpsflow(catalog=catalog, interlocks=interlocks, details=details)
    directory = OpsflowDirectory("http://opsflow.test", "k", transport=mock.transport())

    await status_svc.refresh_codes(
        sm,
        directory,
        ["QITEM0001"],
        status_svc.RefreshOptions(reason="daily", min_age_seconds=0.0, detail_interval_seconds=0.0),
    )
    async with sm() as db:
        hist1, total1 = await status_svc.list_history(db, "QITEM0001")
        st1 = await status_svc.get_status(db, "QITEM0001")
    assert st1 is not None
    assert st1.stop_po is False
    assert total1 > 0

    await status_svc.refresh_codes(
        sm,
        directory,
        ["QITEM0001"],
        status_svc.RefreshOptions(reason="daily", min_age_seconds=0.0, detail_interval_seconds=0.0),
    )
    async with sm() as db:
        _, total2 = await status_svc.list_history(db, "QITEM0001")
    assert total2 == total1

    await engine.dispose()


@pytest.mark.asyncio
async def test_refresh_progress_counts_no_double_fail_and_missing_inv_or_interlock(
    tmp_path: Path,
) -> None:
    """done + failed + skipped == total; missing inventory_item_id or interlock row counts as failed."""
    db_path = tmp_path / "counts.db"
    engine = create_engine(f"sqlite+aiosqlite:///{db_path}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sm = create_sessionmaker(engine)

    catalog, interlocks, details = _sample_catalog(3)
    # Remove interlock row for QITEM0002, and add QNOINV01 without inventory_item_id
    del interlocks["1002"]
    interlocks["1003"]["stop_po_flag"] = "Y"
    catalog["QNOINV01"] = {
        "item": "QNOINV01",
        "item_desc": "No inv id",
        "catalog_group": "Q4.Test",
        "maker": "MAKER-03",
        "model": "M-0",
        "inventory_item_id": "",
    }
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

    mock = MockOpsflow(catalog=catalog, interlocks=interlocks, details=details, fail_detail_ids={"1003"})
    directory = OpsflowDirectory("http://opsflow.test", "k", transport=mock.transport())

    summary = await status_svc.refresh_codes(
        sm,
        directory,
        ["QITEM0001", "QITEM0002", "QITEM0003", "QNOINV01"],
        status_svc.RefreshOptions(reason="manual", min_age_seconds=0.0, detail_interval_seconds=0.0),
    )
    assert summary.total == 4
    assert summary.done == 1       # QITEM0001
    assert summary.failed == 3     # QNOINV01 (no inv), QITEM0002 (no interlock), QITEM0003 (detail fail)
    assert summary.skipped == 0
    assert summary.done + summary.failed + summary.skipped == summary.total

    async with sm() as db:
        st_noinv = await status_svc.get_status(db, "QNOINV01")
        st_noil = await status_svc.get_status(db, "QITEM0002")
    assert st_noinv is not None and "Missing inventory_item_id" in st_noinv.last_error
    assert st_noil is not None and "No interlock row returned" in st_noil.last_error

    await engine.dispose()


@pytest.mark.asyncio
async def test_batch_100_interlocks_sequential_item_detail_and_3_consecutive_errors(tmp_path: Path) -> None:
    """100 codes -> 1 interlock call; item-detail called 1 by 1; 3 consecutive item-detail errors stops loop."""
    db_path = tmp_path / "batch.db"
    engine = create_engine(f"sqlite+aiosqlite:///{db_path}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    sm = create_sessionmaker(engine)

    catalog, interlocks, details = _sample_catalog(100)
    # Seed all 100 items in DB so lookup doesn't need EMS
    async with sm() as db:
        for row in catalog.values():
            db.add(Item(
                item=row["item"],
                item_desc=row["item_desc"],
                catalog_group=row["catalog_group"],
                maker=row["maker"],
                model=row["model"],
                inventory_item_id=row["inventory_item_id"],
            ))
        await db.commit()

    # Fail items 2, 3, 4 consecutively -> loop should stop at item 4 (not call 5..100)
    for inv_id in ("1001", "1002", "1003", "1004"):
        interlocks[inv_id]["stop_po_flag"] = "Y"
    mock = MockOpsflow(
        catalog=catalog,
        interlocks=interlocks,
        details=details,
        fail_detail_ids={"1002", "1003", "1004"},
    )
    directory = OpsflowDirectory("http://opsflow.test", "k", transport=mock.transport())

    summary = await status_svc.refresh_codes(
        sm,
        directory,
        list(catalog.keys()),
        status_svc.RefreshOptions(reason="manual", min_age_seconds=0.0, detail_interval_seconds=0.0),
    )
    interlock_calls = [c for c in mock.calls if c[0] == "item-interlocks"]
    detail_calls = [c for c in mock.calls if c[0] == "item-detail"]
    assert len(interlock_calls) == 1
    assert len(interlock_calls[0][1]["inventory_item_ids"]) == 100
    assert len(detail_calls) == 4  # 1001 ok, 1002/1003/1004 fail -> stop
    assert summary.done == 97
    assert summary.failed == 3
    assert "3 consecutive" in summary.last_error

    await engine.dispose()


def test_api_routes_check_refresh_history_changes_watch_and_daily_auth(tmp_path: Path) -> None:
    import asyncio

    catalog, interlocks, details = _sample_catalog(3)
    mock = MockOpsflow(catalog=catalog, interlocks=interlocks, details=details)

    db_path = tmp_path / "test.db"

    async def _init() -> None:
        eng = create_engine(f"sqlite+aiosqlite:///{db_path}")
        async with eng.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        await eng.dispose()

    asyncio.run(_init())

    with _make_client(tmp_path, mock, min_age=0.0, detail_interval=0.0) as client:
        admin_h = _login(client, "boss01")
        user_h = _login(client, "alice01")

        # /check fetches missing catalog items once, never calls interlocks or item-detail
        r = client.post("/api/v1/items/check", json={"codes": ["QITEM0001", "QITEM0002", "QNOPE001"]}, headers=user_h)
        assert r.status_code == 200, r.text
        data = r.json()
        assert [it["item"] for it in data["items"]] == ["QITEM0001", "QITEM0002"]
        assert data["items"][0]["status"] is None
        assert data["not_found"] == ["QNOPE001"]
        assert [wf for wf, _ in mock.calls] == ["item-catalog-lookup"]

        # Second /check for already-stored codes makes ZERO EMS calls
        calls_before = len(mock.calls)
        r2 = client.post("/api/v1/items/check", json={"codes": ["QITEM0001", "QITEM0002"]}, headers=user_h)
        assert r2.status_code == 200
        assert len(mock.calls) == calls_before

        # Start manual refresh job
        r_ref = client.post("/api/v1/items/status/refresh", json={"codes": ["QITEM0001", "QITEM0002"]}, headers=user_h)
        assert r_ref.status_code == 200, r_ref.text
        job = _wait_job(client, user_h, r_ref.json()["job_id"])
        assert job["done"] == 2 and job["failed"] == 0

        # GET /api/v1/items?maker=MAKER-03 includes stored status
        r_list = client.get("/api/v1/items", params={"maker": "MAKER-03"}, headers=user_h)
        assert r_list.status_code == 200
        listed = r_list.json()["items"]
        assert len(listed) == 1
        assert listed[0]["item"] == "QITEM0001"
        assert listed[0]["status"]["unit_price_po"] == 100.0
        assert listed[0]["status"]["ref_price"] == 95.5

        # GET /{code}/status and /{code}/status/history
        r_st = client.get("/api/v1/items/QITEM0001/status", headers=user_h)
        assert r_st.status_code == 200

        r_hist = client.get("/api/v1/items/QITEM0001/status/history", headers=user_h)
        assert r_hist.status_code == 200
        assert r_hist.json()["total"] > 0

        # Trigger a change and query /status/changes?since=&field=stop_po
        mock.interlocks["1001"]["stop_po_flag"] = "Y"
        mock.details["1001"]["stop_po"] = "Y"
        mock.details["1001"]["stop_po_desc"] = "Discontinued"
        r_ref2 = client.post("/api/v1/items/status/refresh", json={"codes": ["QITEM0001"]}, headers=user_h)
        _wait_job(client, user_h, r_ref2.json()["job_id"])

        r_chg = client.get(
            "/api/v1/items/status/changes",
            params={"since": "2020-01-01T00:00:00Z", "field": "stop_po"},
            headers=user_h,
        )
        assert r_chg.status_code == 200
        chg_items = r_chg.json()["items"]
        assert any(c["item"] == "QITEM0001" and c["old_value"] == "false" and c["new_value"] == "true" for c in chg_items)

        # POST /watch and DELETE /watch
        r_w = client.post("/api/v1/items/watch", json={"codes": ["QITEM0001"], "source": "cart"}, headers=user_h)
        assert r_w.status_code == 200
        assert r_w.json()["codes"] == ["QITEM0001"]

        r_uw = client.request("DELETE", "/api/v1/items/watch", json={"codes": ["QITEM0001"]}, headers=user_h)
        assert r_uw.status_code == 200
        assert r_uw.json()["codes"] == ["QITEM0001"]

        # GET /status/daily: 403 for non-admin, 200 for admin
        assert client.get("/api/v1/items/status/daily", headers=user_h).status_code == 403
        r_daily = client.get("/api/v1/items/status/daily", headers=admin_h)
        assert r_daily.status_code == 200
        assert r_daily.json()["daily_at"] == "06:00"


def test_item_status_out_computed_fields_and_detail_route(tmp_path: Path) -> None:
    """Covers ItemStatusOut computed fields (can_purchase, block_reasons, price_by_site) and POST /{code}/detail."""
    import asyncio

    from procurement_api.models import ItemStatus

    catalog, interlocks, details = _sample_catalog(1)
    mock = MockOpsflow(catalog=catalog, interlocks=interlocks, details=details)
    db_path = tmp_path / "test.db"

    async def _seed() -> None:
        eng = create_engine(f"sqlite+aiosqlite:///{db_path}")
        async with eng.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        sm = create_sessionmaker(eng)
        async with sm() as db:
            db.add(Item(item="QITEM0001", item_desc="Desc 1", inventory_item_id="1001"))
            db.add(
                ItemStatus(
                    item="QITEM0001",
                    stop_po=False,
                    disuse=True,
                    unit_price_status_code="UP005",
                    unit_price_flag="N",
                    price_by_site='{"S01": 1.2, "S05": 5.5}',
                    red_flag=True,
                    quality_mgt_target=True,
                    step_errors='{"price": "price-by-site timeout"}',
                )
            )
            await db.commit()
        await eng.dispose()

    asyncio.run(_seed())

    with _make_client(tmp_path, mock, min_age=0.0, detail_interval=0.0) as client:
        user_h = _login(client, "alice01")

        # GET /{code}/status returns parsed price_by_site, can_purchase=True (UP005/DISUSE only warn), block_reasons=['NO_PRICE', 'DISUSE']
        r_get = client.get("/api/v1/items/QITEM0001/status", headers=user_h)
        assert r_get.status_code == 200, r_get.text
        st = r_get.json()["status"]
        assert st["price_by_site"] == {"S01": 1.2, "S05": 5.5}
        assert st["red_flag"] is True
        assert st["quality_mgt_target"] is True
        assert st["step_errors"] == {"price": "price-by-site timeout"}
        assert st["can_purchase"] is True
        assert st["block_reasons"] == ["NO_PRICE", "DISUSE"]

        # POST /{code}/detail for unknown item returns 404 item_not_found
        r_404 = client.post("/api/v1/items/QNOPE999/detail", json={"force": False}, headers=user_h)
        assert r_404.status_code == 404
        assert r_404.json()["code"] == "item_not_found"

        # POST /{code}/detail for known item returns 200 SingleItemStatusOut
        r_det = client.post("/api/v1/items/QITEM0001/detail", headers=user_h)
        assert r_det.status_code == 200, r_det.text
        assert r_det.json()["item"] == "QITEM0001"
        assert r_det.json()["status"]["vendor_name"] == "ACME"


def test_buyers_route_keeps_the_exact_code_and_records_changes(tmp_path: Path) -> None:
    mock = MockOpsflow()
    mock.buyers = [
        {"item": "QCAC91119", "buyer_id": "7000002", "buyer_name": "Employee 105",
         "po_ownership": "", "po_type_code": "PT001"},
        # item-popup is a LIKE search: a longer code must not be taken for QCAC91119.
        {"item": "QCAC488841", "buyer_id": "7000001", "buyer_name": "Employee 104",
         "po_ownership": "SUPPLYONE", "po_type_code": "PT003"},
    ]
    import asyncio

    async def _init() -> None:
        eng = create_engine(f"sqlite+aiosqlite:///{tmp_path / 'test.db'}")
        async with eng.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        await eng.dispose()

    asyncio.run(_init())
    with _make_client(tmp_path, mock) as client:
        h = _login(client, "alice01")
        r = client.post("/api/v1/items/buyers", json={"codes": ["qcac91119", "QCAD20056"]}, headers=h)
        assert r.status_code == 200, r.text
        rows = {x["item"]: x for x in r.json()}
        assert (rows["QCAC91119"]["buyer_id"], rows["QCAC91119"]["po_ownership"]) == ("7000002", "")
        assert rows["QCAD20056"]["buyer_id"] == "" and rows["QCAD20056"]["buyer_checked_at"]
        assert ("item-buyer", {"item_codes": ["QCAC91119", "QCAD20056"]}) in mock.calls

        mock.buyers[0] = {**mock.buyers[0], "buyer_id": "7000001", "po_ownership": "SUPPLYONE"}
        r = client.post("/api/v1/items/buyers", json={"codes": ["QCAC91119"]}, headers=h)
        assert r.json()[0]["po_ownership"] == "SUPPLYONE"
        hist = client.get("/api/v1/items/QCAC91119/status/history", headers=h).json()
        fields = {(x["field"], x["new_value"]) for x in hist["items"]}
        assert ("buyer_id", "7000001") in fields and ("po_ownership", "SUPPLYONE") in fields

        too_many = client.post("/api/v1/items/buyers", json={"codes": [f"Q{i}" for i in range(51)]}, headers=h)
        assert too_many.status_code == 422
