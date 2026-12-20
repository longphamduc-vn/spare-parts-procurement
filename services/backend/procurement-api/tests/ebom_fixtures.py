"""Shared setup of the EBOM tests: a database with the sample data (seeded once, copied per test)
and users with their roles and positions (tests.test_users_api).

People: boss01 super admin; alice01 requestor of process PB; bob02 requestor of PA; lec03 LEC;
carl04 ADMIN; dave05 viewer. Scopes are enforced.
"""

from __future__ import annotations

import asyncio
import shutil
from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx import Response

from procurement_api import schema_migrations
from procurement_api.api.main import create_app
from procurement_api.auth.authenticator import Authenticator
from procurement_api.sample_seed import seed_sample
from procurement_api.settings import Settings
from tests.fakes import SimSso
from tests.test_users_api import fake_ems, login

E = "/api/v1/ebom"
H = dict[str, str]
SQLITE = "sqlite+aiosqlite:///"
TEAM = "TEAM-TECH-01"
PEOPLE = (("lec03", "LEC", None), ("alice01", None, "PB"), ("bob02", None, "PA"), ("carl04", "ADMIN", None),
          ("dave05", "VIEWER", None))


@pytest.fixture(scope="session")
def sample_db(tmp_path_factory: pytest.TempPathFactory) -> Path:
    path = tmp_path_factory.mktemp("ebom") / "sample.db"
    url = SQLITE + path.as_posix()
    schema_migrations.upgrade(url)
    asyncio.run(seed_sample(url))
    return path


@pytest.fixture
def client(settings: Settings, database_url: str, sample_db: Path) -> Iterator[TestClient]:
    shutil.copyfile(sample_db, database_url.removeprefix(SQLITE))
    app_settings = replace(settings, super_admins=("boss01",), enforce_scopes=True)
    with TestClient(create_app(app_settings, Authenticator(settings.auth, sso=SimSso(), ems=fake_ems))) as c:
        yield c


@pytest.fixture
def people(client: TestClient) -> dict[str, H]:
    boss, _ = login(client, "boss01")
    out: dict[str, H] = {"boss": boss}
    for name, role, process in PEOPLE:
        out[name[:-2]], _ = login(client, name)
        if role:
            assert client.put(f"/api/v1/users/{name}/role", json={"role": role}, headers=boss).status_code == 200
        if process:
            res = client.put(f"/api/v1/users/{name}/position", json={"team": TEAM, "process": process}, headers=boss)
            assert res.status_code == 200, res.text
    return out


def save(c: TestClient, h: H, process: str, reason: str = "INITIAL", **body: Any) -> Response:
    return c.post(f"{E}/processes/{process}/save", json={"reason": reason, **body}, headers=h)


def save_parts(c: TestClient, h: H, reason: str = "INITIAL", **body: Any) -> Response:
    return c.post(f"{E}/parts/save", json={"reason": reason, **body}, headers=h)


def ok(res: Response) -> Any:
    assert res.status_code == 200, res.text
    return res.json()


def problems(res: Response) -> list[str]:
    assert res.status_code == 422, res.text
    assert res.json()["code"] == "EBOM_INVALID"
    return sorted(e["code"] for e in res.json()["errors"])


def read(c: TestClient, h: H, process: str) -> dict[str, Any]:
    return ok(c.get(f"{E}/processes/{process}", headers=h))  # type: ignore[no-any-return]


def rows(view: dict[str, Any]) -> dict[tuple[str, str], dict[str, Any]]:
    return {(r["target_code"], r["item"]): r for r in view["rows"]}


def row(target: str, item: str, qty: int = 1, **extra: Any) -> dict[str, Any]:
    return {"target_code": target, "item": item, "qty": qty, **extra}
