"""Item catalog sync job, categories endpoint, long-running workflow polling and rights."""

from __future__ import annotations

import json
import time
from collections.abc import Callable
from dataclasses import replace
from typing import Any

import httpx
import pytest
import requests
from ems_auth import EmsUser, LoginError
from fastapi.testclient import TestClient

from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.directory import OpsflowDirectory
from procurement_api.settings import AuthSettings, Settings
from tests.fakes import SimSso, sso_login

USERS = {
    "boss01": EmsUser("boss01", "1", "VH000001", "Boss", "D1", "Maintenance", "20001"),
    "alice01": EmsUser("alice01", "2", "VH000002", "Alice", "D1", "Maintenance", "20001"),
}

CATEGORIES = [
    {"code": "QCAT01", "description": "Q4.Coolant", "catalog_group_id": "423", "unique_no": "001"},
    {"code": "QCAT02", "description": "Q4.Belt", "catalog_group_id": "464", "unique_no": "002"},
    {"code": "QCAT03", "description": "Q4.Valve", "catalog_group_id": "567", "unique_no": "003"},
]

ITEMS_BY_CAT: dict[str, list[dict[str, str]]] = {
    "QCAT01": [
        {"item": "QCOOL01", "item_desc": "Coolant A", "catalog_group": "Q4.Coolant",
         "maker": "ACME", "model": "C1", "inventory_item_id": "101"},
        {"item": "QCOOL02", "item_desc": "Coolant B", "catalog_group": "Q4.Coolant",
         "maker": "ACME", "model": "C2", "inventory_item_id": "102"},
    ],
    "QCAT02": [
        {"item": "QBELT01", "item_desc": "Belt X", "catalog_group": "Q4.Belt",
         "maker": "Beta", "model": "B1", "inventory_item_id": "201"},
    ],
    "QCAT03": [],
}


class MockOpsflow:
    """Mock ops-workflow for item-category-list and item-category-items."""

    def __init__(
        self,
        categories: list[dict[str, str]] | None = None,
        items_by_cat: dict[str, list[dict[str, str]]] | None = None,
        fail_categories: set[str] | None = None,
        on_category: Callable[[str], None] | None = None,
        poll_once_for: set[str] | None = None,
    ) -> None:
        self.categories = list(categories if categories is not None else CATEGORIES)
        self.items_by_cat = dict(items_by_cat if items_by_cat is not None else ITEMS_BY_CAT)
        self.fail_categories = set(fail_categories or ())
        self.on_category = on_category
        self.poll_once_for = set(poll_once_for or ())
        self.called_categories: list[str] = []
        self._seq = 0
        self._runs: dict[str, tuple[str, Any]] = {}
        self._polled: set[str] = set()

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/api/v1/workflows/item-category-list/runs":
            self._seq += 1
            rid = f"r{self._seq}"
            self._runs[rid] = ("ems_item_categories", self.categories)
            return httpx.Response(200, json={"run_id": rid, "status": "success"})

        if path == "/api/v1/workflows/item-category-items/runs":
            cat = json.loads(request.content)["inputs"]["category_code"]
            self.called_categories.append(cat)
            if self.on_category:
                self.on_category(cat)
            self._seq += 1
            rid = f"r{self._seq}"
            if cat in self.fail_categories:
                self._runs[rid] = ("error", f"EMS failed for {cat}")
                return httpx.Response(200, json={"run_id": rid, "status": "failed"})
            self._runs[rid] = ("ems_category_items", self.items_by_cat.get(cat, []))
            if cat in self.poll_once_for:
                return httpx.Response(200, json={"run_id": rid, "status": "running"})
            return httpx.Response(200, json={"run_id": rid, "status": "success"})

        if path.startswith("/api/v1/runs/") and path.endswith("/result"):
            rid = path.split("/")[4]
            dataset, payload = self._runs[rid]
            return httpx.Response(200, json={dataset: payload})

        if path.startswith("/api/v1/runs/") and path.endswith("/steps"):
            rid = path.split("/")[4]
            _, msg = self._runs[rid]
            return httpx.Response(
                200,
                json=[{"status": "failed", "error": {"code": "EMS_ERROR", "message": msg}}],
            )

        if path.startswith("/api/v1/runs/"):
            rid = path.split("/")[4]
            self._polled.add(rid)
            return httpx.Response(200, json={"run_id": rid, "status": "success"})

        return httpx.Response(404)


def make_client(
    settings: Settings,
    engine: MockOpsflow,
    *,
    row_cap: int = 0,
    interval: float = 0.0,
) -> TestClient:
    def fake_ems(_s: requests.Session, _a: AuthSettings, sso_id: str) -> EmsUser:
        if sso_id.lower() not in USERS:
            raise LoginError("EMS_USER_NOT_FOUND", "no such user", status_code=401)
        return USERS[sso_id.lower()]

    auth = settings.auth
    cfg = replace(
        settings,
        auth=auth,
        super_admins=("boss01",),
        item_sync_interval_seconds=interval,
        item_sync_row_cap=row_cap,
    )
    directory = OpsflowDirectory("http://engine.test", "k", transport=httpx.MockTransport(engine))
    app = create_app(cfg, Authenticator(auth, sso=SimSso(), ems=fake_ems), directory=directory)
    return TestClient(app)


def login(c: TestClient, user: str) -> dict[str, str]:
    res = sso_login(c, user)
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


def load_categories(c: TestClient, headers: dict[str, str]) -> list[dict[str, Any]]:
    res = c.post("/api/v1/items/categories/refresh", headers=headers)
    assert res.status_code == 200, res.text
    cats: list[dict[str, Any]] = res.json()["categories"]
    return cats


def wait_sync(c: TestClient, headers: dict[str, str], timeout: float = 5.0) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        res = c.get("/api/v1/items/sync", headers=headers)
        assert res.status_code == 200, res.text
        body: dict[str, Any] = res.json()
        if not body["running"]:
            return body
        time.sleep(0.02)
    raise AssertionError("Sync job did not finish in time")


def test_sync_three_categories_idempotent_and_only_stale(
    settings: Settings, migrated: str
) -> None:
    engine = MockOpsflow()
    with make_client(settings, engine, row_cap=2) as c:
        boss = login(c, "boss01")
        load_categories(c, boss)
        start = c.post("/api/v1/items/sync", json={"only_stale": False}, headers=boss)
        assert start.status_code == 200, start.text
        done = wait_sync(c, boss)
        assert done["categories_total"] == 3
        assert done["categories_done"] == 3
        assert done["categories_failed"] == 0
        assert done["items_upserted"] == 3
        assert done["last_error"] == ""

        # Filter items by category_code
        items_res = c.get("/api/v1/items", params={"category_code": "QCAT01"}, headers=boss)
        assert items_res.status_code == 200
        assert items_res.json()["total"] == 2
        assert [i["item"] for i in items_res.json()["items"]] == ["QCOOL01", "QCOOL02"]

        cats = {x["code"]: x for x in c.get("/api/v1/items/categories", headers=boss).json()["categories"]}
        assert cats["QCAT01"]["item_count"] == 2
        assert cats["QCAT01"]["maybe_truncated"] is True
        assert cats["QCAT02"]["item_count"] == 1
        assert cats["QCAT02"]["maybe_truncated"] is False
        assert cats["QCAT03"]["item_count"] == 0

        # Re-run full sync: no duplicate rows
        c.post("/api/v1/items/sync", json={"only_stale": False}, headers=boss)
        wait_sync(c, boss)
        assert c.get("/api/v1/items", headers=boss).json()["total"] == 3

        # Re-run with only_stale=True: skips all recently synced categories
        engine.called_categories.clear()
        c.post("/api/v1/items/sync", json={"only_stale": True}, headers=boss)
        stale_done = wait_sync(c, boss)
        assert stale_done["categories_total"] == 0
        assert engine.called_categories == []


def test_single_error_continues(settings: Settings, migrated: str) -> None:
    engine = MockOpsflow(fail_categories={"QCAT02"})
    with make_client(settings, engine) as c:
        boss = login(c, "boss01")
        load_categories(c, boss)
        c.post("/api/v1/items/sync", json={"only_stale": False}, headers=boss)
        done = wait_sync(c, boss)
        assert done["categories_done"] == 2
        assert done["categories_failed"] == 1
        assert engine.called_categories == ["QCAT01", "QCAT02", "QCAT03"]
        cats = {x["code"]: x for x in c.get("/api/v1/items/categories", headers=boss).json()["categories"]}
        assert "EMS failed for QCAT02" in cats["QCAT02"]["last_error"]


def test_three_consecutive_errors_stop(settings: Settings, migrated: str) -> None:
    four_cats = [
        {"code": f"QERR0{i}", "description": f"Cat {i}", "catalog_group_id": str(i), "unique_no": f"00{i}"}
        for i in range(1, 5)
    ]
    engine = MockOpsflow(
        categories=four_cats,
        items_by_cat={},
        fail_categories={"QERR01", "QERR02", "QERR03"},
    )
    with make_client(settings, engine) as c:
        boss = login(c, "boss01")
        load_categories(c, boss)
        c.post("/api/v1/items/sync", json={"only_stale": False}, headers=boss)
        done = wait_sync(c, boss)
        assert done["categories_failed"] == 3
        assert engine.called_categories == ["QERR01", "QERR02", "QERR03"]
        assert "3 consecutive" in done["last_error"]


def test_stop_and_conflict_and_rights(settings: Settings, migrated: str) -> None:
    engine = MockOpsflow()
    with make_client(settings, engine, interval=0.3) as c:
        boss = login(c, "boss01")
        alice = login(c, "alice01")

        # Non-admin gets 403 on sync endpoints, 200 on categories
        assert c.post("/api/v1/items/sync", json={}, headers=alice).status_code == 403
        assert c.get("/api/v1/items/sync", headers=alice).status_code == 403
        assert c.post("/api/v1/items/sync/stop", headers=alice).status_code == 403
        assert c.get("/api/v1/items/categories", headers=alice).status_code == 200
        assert c.post("/api/v1/items/categories/refresh", headers=alice).status_code == 403
        assert c.get("/api/v1/items/crawl-settings", headers=alice).status_code == 403

        load_categories(c, boss)
        c.post("/api/v1/items/sync", json={"only_stale": False}, headers=boss)
        # Wait briefly until QCAT01 has been called and the job is sleeping in interval
        deadline = time.monotonic() + 3.0
        while not engine.called_categories and time.monotonic() < deadline:
            time.sleep(0.01)
        conflict = c.post("/api/v1/items/sync", json={}, headers=boss)
        assert conflict.status_code == 409
        assert conflict.json()["code"] == "SYNC_ALREADY_RUNNING"
        stop = c.post("/api/v1/items/sync/stop", headers=boss)
        assert stop.status_code == 200

        done = wait_sync(c, boss)
        assert done["categories_done"] == 1
        assert engine.called_categories == ["QCAT01"]


def test_nothing_runs_until_categories_are_loaded(settings: Settings, migrated: str) -> None:
    engine = MockOpsflow()
    with make_client(settings, engine) as c:
        boss = login(c, "boss01")
        res = c.post("/api/v1/items/sync", json={"mode": "all"}, headers=boss)
        assert res.status_code == 409
        assert res.json()["code"] == "NO_CATEGORIES"
        assert engine.called_categories == []
        cats = load_categories(c, boss)
        assert [x["code"] for x in cats] == ["QCAT01", "QCAT02", "QCAT03"]
        assert all(x["last_synced_at"] is None for x in cats)
        assert engine.called_categories == []  # loading the list crawls nothing


def test_crawl_selected_categories_only(settings: Settings, migrated: str) -> None:
    engine = MockOpsflow()
    with make_client(settings, engine) as c:
        boss = login(c, "boss01")
        load_categories(c, boss)
        empty = c.post("/api/v1/items/sync", json={"mode": "selected"}, headers=boss)
        assert empty.status_code == 422
        assert empty.json()["code"] == "NO_CATEGORY_CHOSEN"
        c.post("/api/v1/items/sync", json={"mode": "selected", "category_codes": ["qcat02"]}, headers=boss)
        done = wait_sync(c, boss)
        assert engine.called_categories == ["QCAT02"]
        assert done["categories_total"] == 1
        assert done["items_upserted"] == 1


def test_crawl_settings_saved_and_applied(settings: Settings, migrated: str) -> None:
    engine = MockOpsflow(fail_categories={"QCAT01"})
    with make_client(settings, engine) as c:
        boss = login(c, "boss01")
        first = c.get("/api/v1/items/crawl-settings", headers=boss).json()
        assert first["version"] is None
        assert first["settings"] == first["defaults"]

        bad = c.put("/api/v1/items/crawl-settings", headers=boss,
                    json={"version": None, "settings": {"stale_hours": 0}})
        assert bad.status_code == 422
        assert bad.json()["code"] == "CONFIG_INVALID"

        saved = c.put("/api/v1/items/crawl-settings", headers=boss, json={
            "version": None,
            "settings": {"interval_seconds": 0, "row_cap": 1, "stale_hours": 48,
                         "max_consecutive_errors": 1, "excluded": ["qcat03"]},
        })
        assert saved.status_code == 200, saved.text
        body = saved.json()
        assert body["version"] == 1
        assert body["settings"]["excluded"] == ["QCAT03"]
        assert body["updated_by"] == "VH000001"

        stale = c.put("/api/v1/items/crawl-settings", headers=boss, json={"version": None, "settings": {}})
        assert stale.status_code == 409
        assert stale.json()["code"] == "CONFIG_CHANGED"

        load_categories(c, boss)
        c.post("/api/v1/items/sync", json={"mode": "all"}, headers=boss)
        done = wait_sync(c, boss)
        # One error in a row is the limit now: the crawl stops at the first category.
        assert engine.called_categories == ["QCAT01"]
        assert "1 consecutive" in done["last_error"]

        engine.fail_categories.clear()
        engine.called_categories.clear()
        c.post("/api/v1/items/sync", json={"mode": "all"}, headers=boss)
        wait_sync(c, boss)
        assert engine.called_categories == ["QCAT01", "QCAT02"]  # QCAT03 is excluded
        cats = {x["code"]: x for x in c.get("/api/v1/items/categories", headers=boss).json()["categories"]}
        assert cats["QCAT01"]["maybe_truncated"] is True  # row cap 1 reached


@pytest.mark.asyncio
async def test_long_run_polls_until_success() -> None:
    engine = MockOpsflow(poll_once_for={"QCAT02"})
    directory = OpsflowDirectory("http://engine.test", "k", transport=httpx.MockTransport(engine))
    rows = await directory.fetch_category_items("QCAT02", poll_seconds=0.0, max_seconds=5.0)
    assert len(rows) == 1
    assert rows[0]["item"] == "QBELT01"
    assert len(engine._polled) == 1


@pytest.mark.asyncio
async def test_run_long_cancels_run_on_timeout() -> None:
    from procurement_api.directory import LONG_RUN_MAX_SECONDS
    from procurement_api.errors import AppError

    assert LONG_RUN_MAX_SECONDS == 700.0
    cancel_paths: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if request.method == "POST" and path.endswith("/runs"):
            return httpx.Response(200, json={"run_id": "run_slow", "status": "running"})
        if request.method == "POST" and path.endswith("/cancel"):
            cancel_paths.append(path)
            return httpx.Response(200, json={"run_id": "run_slow", "status": "cancelled"})
        return httpx.Response(200, json={"run_id": "run_slow", "status": "running"})

    directory = OpsflowDirectory("http://engine.test", "k", transport=httpx.MockTransport(handler))
    with pytest.raises(AppError) as exc_info:
        await directory.fetch_category_items("QCAT01", poll_seconds=0.0, max_seconds=0.0)
    assert exc_info.value.code == "DIRECTORY_SEARCH_TIMEOUT"
    assert cancel_paths == ["/api/v1/runs/run_slow/cancel"]


def test_stock_search_endpoint(settings: Settings, migrated: str) -> None:
    sent_inputs: list[dict[str, Any]] = []
    stock_rows = [
        {
            "item": "QDIAPH01",
            "item_desc": "Diaphragm A",
            "catalog_group": "Q4.Diaphragm",
            "maker": "ACME",
            "model": "DDP-222414",
            "inventory_item_id": "501",
            "stock_onhand_qty": "7",
            "stock_allocated_qty": "2",
            "stock_available_qty": "5",
            "ref_price": "120",
            "uom": "EA",
        }
    ]

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/api/v1/workflows/item-stock-search/runs":
            sent_inputs.append(json.loads(request.content)["inputs"])
            return httpx.Response(200, json={"run_id": "rs1", "status": "success"})
        if path == "/api/v1/runs/rs1/result":
            return httpx.Response(200, json={"ems_stock_search": stock_rows})
        return httpx.Response(404)

    class _Handler(MockOpsflow):
        def __call__(self, request: httpx.Request) -> httpx.Response:
            return handler(request)

    with make_client(settings, _Handler()) as c:
        alice = login(c, "alice01")
        bad = c.post("/api/v1/items/stock-search", json={"category_code": "", "model": "a"}, headers=alice)
        assert bad.status_code == 422
        assert bad.json()["code"] == "SEARCH_CRITERIA_REQUIRED"

        res = c.post(
            "/api/v1/items/stock-search",
            json={"category_code": "qcac1306", "category_desc": "Q4.Diaphragm", "stock_only": True},
            headers=alice,
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["total"] == 1
        assert body["items"][0]["item"] == "QDIAPH01"
        assert body["items"][0]["model"] == "DDP-222414"
        assert body["items"][0]["status"]["onhand_qty"] == 7.0
        assert body["items"][0]["status"]["available_qty"] == 5.0
        assert sent_inputs[0] == {
            "category_code": "QCAC1306",
            "category_desc": "Q4.Diaphragm",
            "model": "",
            "stock_flag": "Y",
        }


def _stock_row(code: str, model: str) -> dict[str, Any]:
    return {"item": code, "item_desc": f"Part {code}", "maker": "ACME", "model": model,
            "stock_onhand_qty": "1", "stock_available_qty": "1", "uom": "EA"}


def test_stock_search_by_several_models_merges_duplicates(settings: Settings, migrated: str) -> None:
    # Both models find QSHARED01; "ZZ-404" finds nothing; "dd-1" repeats "DD-1".
    by_model = {
        "DD-1": [_stock_row("QSHARED01", "DD-1"), _stock_row("QONLYA01", "DD-1")],
        "EE-2": [_stock_row("QSHARED01", "EE-2"), _stock_row("QONLYB01", "EE-2")],
        "ZZ-404": [],
    }
    sent_models: list[str] = []

    class _Handler(MockOpsflow):
        def __call__(self, request: httpx.Request) -> httpx.Response:
            path = request.url.path
            if path == "/api/v1/workflows/item-stock-search/runs":
                model = json.loads(request.content)["inputs"]["model"]
                sent_models.append(model)
                return httpx.Response(200, json={"run_id": f"run-{model}", "status": "success"})
            if path.startswith("/api/v1/runs/run-") and path.endswith("/result"):
                model = path.removeprefix("/api/v1/runs/run-").removesuffix("/result")
                return httpx.Response(200, json={"ems_stock_search": by_model[model]})
            return httpx.Response(404)

    with make_client(settings, _Handler()) as c:
        alice = login(c, "alice01")
        res = c.post(
            "/api/v1/items/stock-search",
            json={"models": ["DD-1", " EE-2 ", "dd-1", "", "ZZ-404"]},
            headers=alice,
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert sent_models == ["DD-1", "EE-2", "ZZ-404"]
        assert [i["item"] for i in body["items"]] == ["QONLYA01", "QONLYB01", "QSHARED01"]
        assert body["total"] == 3
        assert body["models_without_results"] == ["ZZ-404"]

        short = c.post("/api/v1/items/stock-search", json={"models": ["DD-1", "x"]}, headers=alice)
        assert short.json()["code"] == "SEARCH_CRITERIA_REQUIRED"
        many = c.post(
            "/api/v1/items/stock-search", json={"models": [f"M-{n}" for n in range(31)]}, headers=alice
        )
        assert many.json()["code"] == "TOO_MANY_MODELS"
