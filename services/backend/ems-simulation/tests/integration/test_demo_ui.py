"""Demo control page (/ui) and its API (/admin/demo/*)."""

import pytest
from httpx import AsyncClient

from ems_sim.server.faults import faults

STOCK = "/ems/spare_parts/stock_status/search.do"


@pytest.fixture(autouse=True)
def _no_faults():
    faults.clear()
    yield
    faults.clear()


async def test_ui_page_and_root(client: AsyncClient):
    r = await client.get("/ui")
    assert r.status_code == 200 and "demo control" in r.text
    r = await client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307) and r.headers["location"] == "/ui"


async def test_status(client: AsyncClient):
    s = (await client.get("/admin/demo/status")).json()
    assert s["apis"] > 0 and s["counts"]["items"] > 0


async def test_item_create_edit_delete(client: AsyncClient):
    body = {"description": "DEMO BEARING", "uom": "EA", "status": "Active",
            "onhand_qty": 3, "available_qty": 2, "target_qty": 8, "safety_qty": 1}
    r = await client.put("/admin/demo/items/ZZDEMO001", json=body)
    assert r.status_code == 200 and r.json()["target_qty"] == 8
    body["onhand_qty"] = 42
    await client.put("/admin/demo/items/ZZDEMO001", json=body)
    items = (await client.get("/admin/demo/items", params={"q": "ZZDEMO"})).json()["items"]
    assert [i["onhand_qty"] for i in items] == [42]
    assert (await client.delete("/admin/demo/items/ZZDEMO001")).status_code == 200
    assert (await client.delete("/admin/demo/items/ZZDEMO001")).status_code == 404


async def test_fault_error_and_down(client: AsyncClient):
    api_id = "spare_parts.stock_status.search"
    r = await client.put(f"/admin/demo/faults/{api_id}", json={"mode": "error", "message": "boom"})
    assert api_id in r.json()["faults"]
    r = await client.post(STOCK, json={}, headers={"Accept": "application/json"})
    assert r.status_code == 200 and "boom" in r.text

    await client.put("/admin/demo/faults/*", json={"mode": "down"})
    await client.delete(f"/admin/demo/faults/{api_id}")
    r = await client.post(STOCK, json={}, headers={"Accept": "application/json"})
    assert r.status_code == 503

    await client.delete("/admin/demo/faults/all")
    assert (await client.get("/admin/demo/faults")).json()["faults"] == {}
    logs = (await client.get("/admin/logs")).json()["logs"]
    assert {"FAULT_ERROR", "FAULT_DOWN"} <= {e["execution_result"] for e in logs}


async def test_fault_unknown_api(client: AsyncClient):
    r = await client.put("/admin/demo/faults/no.such.api", json={"mode": "down"})
    assert r.status_code == 404


async def test_try_api(client: AsyncClient):
    t = (await client.get("/admin/demo/try/spare_parts.stock_status.search")).json()
    assert "ds_search" in t["datasets"]
    r = await client.post("/admin/demo/try", json={"api_id": "common.code.list", "params": {}, "datasets": {}})
    assert r.status_code == 200
    out = r.json()
    assert "errorCode" in out["params"] and out["xml"].startswith("<?xml")


async def test_users_and_reset(client: AsyncClient):
    r = await client.post("/admin/demo/users", json={"username": "demo_guest", "name": "Demo Guest"})
    assert r.status_code == 200
    assert (await client.post("/admin/demo/users", json={"username": "DEMO_GUEST", "name": "x"})).status_code == 409
    await client.put("/admin/demo/faults/*", json={"mode": "delay", "delay_ms": 1})
    s = (await client.post("/admin/demo/reset")).json()
    assert s["faults"] == 0
    users = (await client.get("/admin/sso")).json()["users"]
    assert "demo_guest" not in {u["username"] for u in users}


async def test_apis_in_use(client: AsyncClient, tmp_path, monkeypatch):
    from ems_sim.config import settings

    (tmp_path / "stock.yml").write_text(
        f"steps:\n- id: a\n  with:\n    operation: {STOCK}\n- id: b\n  with:\n    operation: /ems/no/such.do\n",
        encoding="utf-8",
    )
    (tmp_path / "ems-sample-capture.yml").write_text("    operation: purchasing.item.popup_retrieve\n", encoding="utf-8")
    monkeypatch.setattr(settings, "opsflow_workflows_dir", tmp_path)
    await client.post(STOCK, json={}, headers={"Accept": "application/json"})

    d = (await client.get("/admin/demo/apis")).json()
    by_id = {a["id"]: a for a in d["apis"]}
    stock = by_id["spare_parts.stock_status.search"]
    assert stock["used_by"] == ["stock"] and stock["calls"] >= 1
    assert by_id["purchasing.item.popup_retrieve"]["used_by"] == []  # the sample capture is not a caller
    assert by_id["common.login.login"]["used_by"] == ["ems-auth (sign-in)"]
    assert d["missing"] == [{"path": "/ems/no/such.do", "used_by": ["stock"]}]


async def test_api_enabled_toggle(client: AsyncClient):
    api_id = "spare_parts.stock_status.search"
    assert (await client.put(f"/admin/demo/apis/{api_id}/enabled", json={"enabled": False})).status_code == 200
    r = await client.post(STOCK, json={}, headers={"Accept": "application/json"})
    assert r.status_code == 503
    await client.put(f"/admin/demo/apis/{api_id}/enabled", json={"enabled": True})
    r = await client.post(STOCK, json={}, headers={"Accept": "application/json"})
    assert r.status_code != 503
