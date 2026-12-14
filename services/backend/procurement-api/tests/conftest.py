from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from procurement_api import schema_migrations
from procurement_api.api.main import create_app
from procurement_api.settings import ApiConsumer, Settings

API_KEY = "test-web-key"
ADMIN_KEY = "test-admin-key"


@pytest.fixture
def database_url(tmp_path: Path) -> str:
    return f"sqlite+aiosqlite:///{(tmp_path / 'procurement.db').as_posix()}"


@pytest.fixture
def settings(database_url: str) -> Settings:
    return Settings(
        env="test",
        database_url=database_url,
        # Most tests act as engineers who were never granted a role (the real default is VIEWER).
        default_role="REQUESTOR",
        # Most tests do not place their users in teams; test_scopes.py turns the scopes on.
        enforce_scopes=False,
        api_keys={
            API_KEY: ApiConsumer("procurement-web"),
            ADMIN_KEY: ApiConsumer("admin", is_admin=True),
        },
    )


@pytest.fixture
def migrated(database_url: str) -> str:
    schema_migrations.upgrade(database_url)
    return database_url


@pytest.fixture
def client(settings: Settings, migrated: str) -> Iterator[TestClient]:
    with TestClient(create_app(settings)) as c:
        yield c
