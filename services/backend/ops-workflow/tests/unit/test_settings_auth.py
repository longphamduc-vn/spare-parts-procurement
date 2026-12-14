"""Tests for environment driven settings and API key resolution."""

import hashlib

import pytest

from opsflow.api import auth
from opsflow.settings import expand_env_placeholders, load_settings, reset_settings_cache


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch: pytest.MonkeyPatch):
    for var in (
        "OPSFLOW_ENV",
        "OPSFLOW_API_KEY",
        "OPSFLOW_ADMIN_KEY",
        "OPSFLOW_API_KEYS",
        "OPSFLOW_API_KEYS_HASHED",
        "OPSFLOW_DATABASE_URL",
        "DATABASE_URL",
    ):
        monkeypatch.delenv(var, raising=False)
    reset_settings_cache()
    yield
    reset_settings_cache()


def test_dev_defaults_only_in_development(monkeypatch: pytest.MonkeyPatch) -> None:
    assert "test_api_key" in load_settings().api_keys
    monkeypatch.setenv("OPSFLOW_ENV", "production")
    prod = load_settings()
    assert prod.api_keys == {} and prod.api_keys_hashed == {}
    assert prod.enable_db_explorer is False


def test_configured_keys_replace_dev_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPSFLOW_API_KEY", "op-key")
    monkeypatch.setenv("OPSFLOW_ADMIN_KEY", "adm-key")
    s = load_settings()
    assert set(s.api_keys) == {"op-key", "adm-key"}
    assert "admin" in s.api_keys["adm-key"].scopes
    assert "admin" not in s.api_keys["op-key"].scopes


def test_database_url_prefers_prefixed_name(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "sqlite+aiosqlite:///legacy.db")
    assert load_settings().database_url.endswith("legacy.db")
    monkeypatch.setenv("OPSFLOW_DATABASE_URL", "sqlite+aiosqlite:///new.db")
    assert load_settings().database_url.endswith("new.db")


async def test_hashed_keys_authenticate(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPSFLOW_ENV", "production")
    digest = hashlib.sha256(b"s3cret-key").hexdigest()
    monkeypatch.setenv(
        "OPSFLOW_API_KEYS_HASHED",
        f'{{"{digest}": {{"consumer_id": "erp", "scopes": ["datasets:read"]}}}}',
    )
    reset_settings_cache()
    consumer = await auth.get_current_consumer(api_key_hdr="s3cret-key")
    assert consumer.consumer_id == "erp"
    assert consumer.has_scope("datasets:read")
    assert not consumer.has_scope("runs:trigger")
    from fastapi import HTTPException

    with pytest.raises(HTTPException):
        await auth.get_current_consumer(api_key_hdr="test_api_key")


def test_expand_env_placeholders(monkeypatch: pytest.MonkeyPatch) -> None:
    from opsflow.secrets import provider

    monkeypatch.setattr(provider, "_default_provider", provider.EnvSecretProvider())
    monkeypatch.setenv("EMS_BASE_URL", "http://ems-simulation:9000")
    monkeypatch.setenv("EMS_PASSWORD", "pw-123")
    out = expand_env_placeholders(
        {
            "base_url": "${EMS_BASE_URL:-http://localhost:9000}",
            "other": "${MISSING_VAR:-fallback}",
            "auth": {"password": "${secrets.EMS_PASSWORD}"},
            "expr": "${inputs.keep_me}",
        }
    )
    assert out["base_url"] == "http://ems-simulation:9000"
    assert out["other"] == "fallback"
    assert out["auth"]["password"] == "pw-123"
    assert out["expr"] == "${inputs.keep_me}"

    from opsflow.core.logger import _safe_str

    assert "pw-123" not in _safe_str({"body": "USER_PW=pw-123"})
