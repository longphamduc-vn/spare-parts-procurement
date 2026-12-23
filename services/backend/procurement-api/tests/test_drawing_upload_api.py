"""Upload, remove and hide drawing images through the API, with the permissions."""

from __future__ import annotations

import base64
from dataclasses import replace
from pathlib import Path

import httpx
from ems_auth import EmsUser, LoginError
from fastapi.testclient import TestClient

from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.settings import Settings
from tests.fakes import SimSso, sso_login
from tests.test_drawings import png

USERS = {
    "boss01": EmsUser("boss01", "1", "VH000001", "Boss", "D1", "Maintenance", "20001"),
    "alice01": EmsUser("alice01", "2", "VH000002", "Alice", "D1", "Maintenance", "20001"),
    "bob01": EmsUser("bob01", "3", "VH000003", "Bob", "D1", "Maintenance", "20001"),
}


def no_fdm(_: httpx.Request) -> httpx.Response:
    return httpx.Response(200, json={"drawings": []})


def client(settings: Settings, tmp_path: Path) -> TestClient:
    def fake_ems(_s: object, _a: object, sso_id: str) -> EmsUser:
        if sso_id.lower() not in USERS:
            raise LoginError("EMS_USER_NOT_FOUND", "no such user", status_code=401)
        return USERS[sso_id.lower()]

    cfg = replace(settings, super_admins=("boss01",), drawings_dir=str(tmp_path / "drawings"))
    app = create_app(cfg, Authenticator(cfg.auth, sso=SimSso(), ems=fake_ems))
    from procurement_api.drawings import OpsflowFdm

    app.state.fdm = OpsflowFdm("http://engine", "k", transport=httpx.MockTransport(no_fdm))
    return TestClient(app)


def login(c: TestClient, user: str) -> dict[str, str]:
    res = sso_login(c, user)
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['token']}"}


def body(data: bytes, name: str = "photo.png") -> dict[str, str]:
    return {"file_name": name, "content_type": "image/png", "data_base64": base64.b64encode(data).decode()}


def test_upload_remove_and_hide(settings: Settings, migrated: str, tmp_path: Path) -> None:
    with client(settings, tmp_path) as c:
        boss, alice, bob = login(c, "boss01"), login(c, "alice01"), login(c, "bob01")
        up = c.post("/api/v1/items/qcab73694/drawings", json=body(png("red", (600, 400))), headers=alice)
        assert up.status_code == 200, up.text
        img = up.json()
        assert (img["source"], img["uploaded_by"], img["drawing_no"], img["hidden"]) == ("upload", "VH000002", "photo", False)
        assert c.get(img["url"]).status_code == 200

        listed = c.get("/api/v1/items/QCAB73694/drawings", headers=bob).json()["images"]
        assert [i["id"] for i in listed] == [img["id"]]

        bad = c.post("/api/v1/items/QCAB73694/drawings", json={**body(b"x"), "data_base64": "%%%"}, headers=alice)
        assert bad.json()["code"] == "UPLOAD_BAD_DATA"
        assert c.post("/api/v1/items/QCAB73694/drawings", json=body(b"not a picture"), headers=alice).json()["code"] == "UPLOAD_NOT_IMAGE"

        hide = f"/api/v1/items/QCAB73694/drawings/{img['id']}/hidden"
        assert c.put(hide, json={"hidden": True}, headers=alice).status_code == 403
        assert c.put(hide, json={"hidden": True}, headers=boss).json()["hidden"] is True

        remove = f"/api/v1/items/QCAB73694/drawings/{img['id']}"
        assert c.delete(remove, headers=bob).status_code == 403
        assert c.delete(remove, headers=alice).status_code == 204
        assert c.delete(remove, headers=alice).status_code == 404

        other = c.post("/api/v1/items/QCAB73694/drawings", json=body(png("blue", (600, 400))), headers=bob).json()
        assert c.delete(f"/api/v1/items/QCAB73694/drawings/{other['id']}", headers=boss).status_code == 204
