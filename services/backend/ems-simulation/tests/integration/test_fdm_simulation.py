"""Simulated FDM: SSO session, search, detail page, file, as ops-workflow's FDM client calls them."""

import re

from httpx import AsyncClient

from ems_sim.fdm.routes import DETAIL_PATH, MAIN_PATH, SEARCH_PATH, count_overrides
from ems_sim.sso.state import sso_state

QCODE = "QCAC06726"  # a seeded item
FORM = {"site": "S1", "fab": "10001", "qcode": QCODE, "version": "latest", "start": "1", "end": "500"}


async def _sign_in(client: AsyncClient) -> None:
    sso_state.login("ops_user")
    token = sso_state.issue_token()
    r = await client.get("/sso/exchange", params={"url": MAIN_PATH, "token": token})
    assert r.status_code in (200, 302)


async def test_without_session_every_step_is_the_login_page(client: AsyncClient):
    client.cookies.clear()
    r = await client.post(SEARCH_PATH, data=FORM)
    assert "sso-login.form" in r.text
    r = await client.get(DETAIL_PATH, params={"id": "x"})
    assert "sso-login.form" in r.text


async def test_search_detail_and_file(client: AsyncClient):
    count_overrides[QCODE] = 2
    try:
        await _sign_in(client)
        rows = (await client.post(SEARCH_PATH, data=FORM)).json()["drawings"]
        drawings = [r for r in rows if r["type"] != "CAD"]
        assert len(drawings) == 2 and all(r["id"] for r in drawings)

        d = drawings[1]
        page = await client.get(DETAIL_PATH, params={"id": d["id"],
                                                     "fab": d["fab"], "folder": d["folder"]})
        link = re.search(r'href="([^"]*viewContent/[^"]+)"', page.text).group(1)
        file = await client.get(link)
        assert file.headers["content-type"] == "image/png"
        assert file.content[:8] == b"\x89PNG\r\n\x1a\n" and len(file.content) > 1000
    finally:
        count_overrides.pop(QCODE, None)


async def test_unknown_qcode_and_zero_drawings(client: AsyncClient):
    await _sign_in(client)
    form = dict(FORM, qcode="QZZZ44444")
    assert (await client.post(SEARCH_PATH, data=form)).json()["drawings"] == []
    r = await client.put(f"/admin/demo/fdm/{QCODE}", json={"count": 0})
    assert r.json()["drawings"] == []
    assert (await client.post(SEARCH_PATH, data=FORM)).json()["drawings"] == []
    await client.delete(f"/admin/demo/fdm/{QCODE}")


async def test_item_fdm_url_opens_the_simulated_page(client: AsyncClient):
    count_overrides[QCODE] = 1
    try:
        r = await client.post("/admin/demo/try", json={
            "api_id": "spare_parts.item_detail.retrieve", "params": {},
            "datasets": {"ds_Input": [{"organizationId": "20001", "inventoryItemId": "500001"}]}})
        url = r.json()["datasets"]["ds_Item"][0]["fdmUrl"]
        assert url.endswith(f"/fdm/drawing/qcode?qcode={QCODE}")
        page = await client.get(url.split("9000", 1)[-1])
        img = re.search(r'<img src="([^"]+)"', page.text).group(1)
        assert (await client.get(img)).headers["content-type"] == "image/png"
    finally:
        count_overrides.pop(QCODE, None)


async def test_stock_status_fdm_url_is_the_simulated_page(client: AsyncClient):
    r = await client.post("/admin/demo/try", json={
        "api_id": "spare_parts.stock_status.search", "params": {},
        "datasets": {"ds_search": [{"organizationId": "20001"}], "ds_ItemInfo": [{"item": QCODE}]}})
    row = r.json()["datasets"]["ds_result"][0]
    assert row["fdmUrl"].endswith(f"/fdm/drawing/qcode?qcode={QCODE}")
