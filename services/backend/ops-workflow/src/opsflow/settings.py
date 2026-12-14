"""Centralized runtime configuration for ops-workflow.

Every setting is read from environment variables. The canonical names use the
``OPSFLOW_`` prefix (matching the root ``.env.example``); a few legacy
un-prefixed names are still accepted so existing docker-compose files keep
working.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any

_TRUE = {"1", "true", "yes", "on"}

# Scopes understood by the API. "admin" implies every other scope.
ALL_SCOPES: frozenset[str] = frozenset(
    {
        "workflows:read",
        "workflows:reload",
        "runs:read",
        "runs:trigger",
        "runs:delete",
        "approvals:decide",
        "datasets:read",
        "database:read",
        "webhooks:manage",
        "edms:auth",
        "fdm:read",
        "mail:send",
        "admin",
    }
)

# Scopes granted to the development "operator" key used by ops-portal.
OPERATOR_SCOPES: frozenset[str] = frozenset(
    {
        "workflows:read",
        "workflows:reload",
        "runs:read",
        "runs:trigger",
        "runs:delete",
        "approvals:decide",
        "datasets:read",
        "database:read",
        "webhooks:manage",
        "fdm:read",
        "mail:send",
    }
)

DEV_DEFAULT_API_KEY = "test_api_key"
DEV_DEFAULT_ADMIN_KEY = "admin_key"


def _env(*names: str, default: str | None = None) -> str | None:
    for name in names:
        val = os.getenv(name)
        if val is not None and val.strip() != "":
            return val.strip()
    return default


def _env_bool(*names: str, default: bool) -> bool:
    val = _env(*names)
    if val is None:
        return default
    return val.lower() in _TRUE


def _env_int(*names: str, default: int) -> int:
    val = _env(*names)
    if val is None:
        return default
    try:
        return int(val)
    except ValueError:
        return default


@dataclass(frozen=True)
class ApiKeyEntry:
    """A configured API consumer credential."""

    consumer_id: str
    scopes: frozenset[str]


@dataclass(frozen=True)
class Settings:
    """Resolved runtime configuration."""

    env: str = "development"
    database_url: str = "sqlite+aiosqlite:///opsflow.db"
    workflows_dir: Path = Path("workflows")
    log_dir: Path = Path("logs")
    worker_concurrency: int = 5
    timezone: str = "Asia/Ho_Chi_Minh"
    enable_cron: bool = True
    enable_db_explorer: bool = True
    ems_sim_database_path: Path | None = None
    cors_origins: tuple[str, ...] = ("*",)
    webhook_secret: str | None = None
    approval_sweep_interval_sec: float = 60.0
    # Plain-text keys (development convenience) and SHA-256 hashed keys.
    api_keys: dict[str, ApiKeyEntry] = field(default_factory=dict)
    api_keys_hashed: dict[str, ApiKeyEntry] = field(default_factory=dict)

    @property
    def is_development(self) -> bool:
        return self.env.lower() in ("dev", "development", "local", "test")

    @property
    def sqlite_path(self) -> Path | None:
        """Return the SQLite file path backing ``database_url`` (None for other engines)."""
        url = self.database_url
        for prefix in ("sqlite+aiosqlite:///", "sqlite:///"):
            if url.startswith(prefix):
                raw = url[len(prefix) :]
                if raw in ("", ":memory:"):
                    return None
                return Path(raw).resolve()
        return None


def _parse_scopes(raw: Any) -> frozenset[str]:
    if isinstance(raw, str):
        items = [s.strip() for s in raw.split(",")]
    elif isinstance(raw, (list, tuple, set)):
        items = [str(s).strip() for s in raw]
    else:
        items = []
    return frozenset(s for s in items if s)


def _parse_key_map(raw: str | None, label: str) -> dict[str, ApiKeyEntry]:
    """Parse ``{"<key-or-hash>": {"consumer_id": "...", "scopes": [...]}}``.

    The value may also be a bare list of scopes, in which case the consumer id
    is derived from the label and the position of the entry.
    """
    if not raw:
        return {}
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError(f"{label} must be valid JSON: {exc}") from exc
    if not isinstance(data, dict):
        raise ValueError(f"{label} must be a JSON object")

    result: dict[str, ApiKeyEntry] = {}
    for idx, (key, val) in enumerate(data.items()):
        if isinstance(val, dict):
            consumer = str(val.get("consumer_id") or f"{label.lower()}_{idx}")
            scopes = _parse_scopes(val.get("scopes", []))
        else:
            consumer = f"{label.lower()}_{idx}"
            scopes = _parse_scopes(val)
        result[str(key).strip().lower() if label == "HASHED" else str(key)] = ApiKeyEntry(
            consumer_id=consumer, scopes=scopes
        )
    return result


def load_settings() -> Settings:
    """Build settings from the current process environment."""
    env = _env("OPSFLOW_ENV", "ENGINE_ENV", default="development") or "development"
    is_dev = env.lower() in ("dev", "development", "local", "test")

    api_keys = _parse_key_map(_env("OPSFLOW_API_KEYS"), "PLAIN")
    hashed = _parse_key_map(_env("OPSFLOW_API_KEYS_HASHED"), "HASHED")

    operator_key = _env("OPSFLOW_API_KEY")
    admin_key = _env("OPSFLOW_ADMIN_KEY")
    if operator_key:
        api_keys.setdefault(operator_key, ApiKeyEntry("operator", OPERATOR_SCOPES))
    if admin_key:
        api_keys.setdefault(admin_key, ApiKeyEntry("admin", frozenset({"admin"})))

    if is_dev and not api_keys and not hashed:
        # Zero-config development defaults. Never active outside development.
        api_keys = {
            DEV_DEFAULT_API_KEY: ApiKeyEntry("test_client", OPERATOR_SCOPES),
            DEV_DEFAULT_ADMIN_KEY: ApiKeyEntry("admin", frozenset({"admin"})),
        }

    ems_db = _env("OPSFLOW_EMS_SIM_DATABASE_PATH")
    cors = _env("OPSFLOW_CORS_ORIGINS", default="*") or "*"

    return Settings(
        env=env,
        database_url=_env(
            "OPSFLOW_DATABASE_URL", "DATABASE_URL", default="sqlite+aiosqlite:///opsflow.db"
        )
        or "sqlite+aiosqlite:///opsflow.db",
        workflows_dir=Path(_env("OPSFLOW_WORKFLOWS_DIR", "WORKFLOWS_DIR", default="workflows") or "workflows"),
        log_dir=Path(_env("OPSFLOW_LOG_DIR", default="logs") or "logs"),
        worker_concurrency=max(1, _env_int("OPSFLOW_WORKER_CONCURRENCY", "WORKER_CONCURRENCY", default=5)),
        timezone=_env("OPSFLOW_TIMEZONE", "PLATFORM_TIMEZONE", default="Asia/Ho_Chi_Minh")
        or "Asia/Ho_Chi_Minh",
        enable_cron=_env_bool("OPSFLOW_ENABLE_CRON", default=True),
        enable_db_explorer=_env_bool("OPSFLOW_ENABLE_DB_EXPLORER", default=is_dev),
        ems_sim_database_path=Path(ems_db).resolve() if ems_db else None,
        cors_origins=tuple(o.strip() for o in cors.split(",") if o.strip()),
        webhook_secret=_env("OPSFLOW_WEBHOOK_SECRET", "WEBHOOK_SECRET"),
        approval_sweep_interval_sec=float(_env_int("OPSFLOW_APPROVAL_SWEEP_SECONDS", default=60)),
        api_keys=api_keys,
        api_keys_hashed=hashed,
    )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return process-wide cached settings."""
    return load_settings()


def reset_settings_cache() -> None:
    """Clear cached settings (used by tests after mutating the environment)."""
    get_settings.cache_clear()


def expand_env_placeholders(value: Any) -> Any:
    """Recursively expand placeholders in connector configuration.

    * ``${VAR}`` / ``${VAR:-default}`` - process environment (upper-case names only,
      so workflow expressions such as ``${inputs.x}`` are left untouched)
    * ``${secrets.KEY}`` - resolved through the configured secret provider and
      registered for log masking
    """
    import re

    from opsflow.secrets.provider import get_secret_provider, register_sensitive_value

    pattern = re.compile(r"\$\{([A-Z][A-Z0-9_]*)(?::-([^}]*))?\}")
    secret_pattern = re.compile(r"\$\{secrets\.([A-Za-z0-9_]+)\}")

    def _sub(match: re.Match[str]) -> str:
        name, default = match.group(1), match.group(2)
        val = os.getenv(name)
        if val is None or val == "":
            return default if default is not None else ""
        return val

    def _secret(match: re.Match[str]) -> str:
        try:
            val = get_secret_provider().get_secret(match.group(1))
        except Exception:
            return ""
        register_sensitive_value(val)
        return val

    if isinstance(value, str):
        return pattern.sub(_sub, secret_pattern.sub(_secret, value))
    if isinstance(value, dict):
        return {k: expand_env_placeholders(v) for k, v in value.items()}
    if isinstance(value, list):
        return [expand_env_placeholders(v) for v in value]
    return value
