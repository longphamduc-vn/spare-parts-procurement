"""Runtime configuration, read from environment variables only.

Every variable uses the ``PROCUREMENT_API_`` prefix and is documented in the root
``.env.example``.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache
from typing import TypeVar
from urllib.parse import urlsplit

from ems_auth.config import SIMULATOR_HOSTS, EmsAuthConfig, simulator_hosts

_TRUE = {"1", "true", "yes", "on"}
N = TypeVar("N", int, float)

# Development-only keys, active only when PROCUREMENT_API_ENV=development and no key is set.
DEV_DEFAULT_API_KEY = "procurement_dev_key"
DEV_DEFAULT_ADMIN_KEY = "procurement_admin_key"
# ops-workflow's development operator key, used when PROCUREMENT_API_OPSFLOW_KEY is not set.
DEV_DEFAULT_OPSFLOW_KEY = "test_api_key"
# ops-workflow's development admin key, used when PROCUREMENT_API_OPSFLOW_ADMIN_KEY is not set.
DEV_DEFAULT_OPSFLOW_ADMIN_KEY = "admin_key"


def _env(name: str, default: str | None = None) -> str | None:
    val = os.getenv(name)
    if val is None or val.strip() == "":
        return default
    return val.strip()


def _env_list(name: str) -> tuple[str, ...]:
    raw = _env(name, "") or ""
    return tuple(part.strip() for part in raw.split(",") if part.strip())


@dataclass(frozen=True)
class ApiConsumer:
    """Who an API key belongs to."""

    consumer_id: str
    is_admin: bool = False


# Roles of procurement-web users (same names as the web's UserRole). ADMIN may grant roles.
# Shown as: ADMIN Admin, REQUESTOR Engineer, LEC, VIEWER Viewer; a lead is a flag on the person.
# (read only, the default). docs/plans/permissions-plan.md.
ROLES = ("ADMIN", "REQUESTOR", "LEC", "VIEWER")
@dataclass(frozen=True)
class AuthSettings(EmsAuthConfig):
    """User login, always through SSO: SSO agent -> ssoId -> EMS login. Machines without the
    real SSO point the EMS and SSO settings at ems-simulation (simulated SSO). Where EMS and SSO are:
    ``EmsAuthConfig`` (ems-auth)."""

    session_hours: int = 12
    #: "sso" (SSO agent -> ssoId -> EMS login), "windows" (the Windows account of the browser's
    #: user, found in the EMS employee directory), or both in the order the web tries them
    #: ("sso,windows": Windows when SSO fails, while SSO cannot log in other PCs).
    mode: str = "sso"
    #: Windows domains allowed to log in (e.g. "corp"); required in windows mode, so local
    #: accounts of a PC never log in.
    windows_domains: tuple[str, ...] = ()

    @property
    def methods(self) -> tuple[str, ...]:
        """The login methods, in the order the web tries them."""
        return tuple(self.mode.split(","))

    @property
    def windows_enabled(self) -> bool:
        return "windows" in self.methods


@dataclass(frozen=True)
class OpsflowSettings:
    """ops-workflow, the only way to EMS business data (here: the employee directory)."""

    url: str = "http://127.0.0.1:8000"
    # Needs the scopes runs:trigger, runs:read, datasets:read, fdm:read, mail:send.
    api_key: str = ""
    # Operations console of super admins (api/routes/ops.py), kept apart so api_key keeps its small
    # scope set. Needs workflows:read, workflows:reload, runs:read, runs:trigger, runs:delete,
    # approvals:decide, database:read. Empty: the ops routes answer 503.
    admin_api_key: str = ""
    timeout_seconds: float = 15.0


@dataclass(frozen=True)
class LlmSettings:
    """The company LLM chat service (procurement_api.llm_chat). Empty url: the assistant is off."""

    url: str = ""
    model: str = ""
    timeout_seconds: float = 60.0
    #: A page of the service served on GET, where the SSO login returns; empty: no SSO (simulator).
    sso_login_url: str = ""
    #: The page the service's web asks first for the signed-in user; asked after each SSO login.
    sso_check_url: str = ""
    #: The SSO (host, agent) the session is opened with; None: no SSO.
    sso: EmsAuthConfig | None = None

    @property
    def enabled(self) -> bool:
        return bool(self.url and self.model)


@dataclass(frozen=True)
class Settings:
    env: str = "development"
    database_url: str = "sqlite+aiosqlite:///procurement.db"
    log_level: str = "INFO"
    cors_origins: tuple[str, ...] = ()
    # Plain API key -> consumer. Built from PROCUREMENT_API_KEY / PROCUREMENT_API_ADMIN_KEY.
    api_keys: dict[str, ApiConsumer] = field(default_factory=dict)
    auth: AuthSettings = field(default_factory=AuthSettings)
    opsflow: OpsflowSettings = field(default_factory=OpsflowSettings)
    llm: LlmSettings = field(default_factory=LlmSettings)
    # Login names (ds_UserInfo.ssoId, lower case) that are always ADMIN and may grant ADMIN.
    super_admins: tuple[str, ...] = ()
    # Role of a user nobody has granted a role to.
    default_role: str = "VIEWER"
    # Apply the scopes of the permission table (department, team, part, process): users see and
    # change only their own data. Off: roles are still checked, data is not limited (older setups).
    enforce_scopes: bool = True
    # Folder of procurement-api-calls.log (one line per call to SSO / EMS); "" = no call log.
    call_log_dir: str = ""
    # Folder of the drawing images (WebP) scraped from FDM.
    drawings_dir: str = "data/drawings"
    # Delay (seconds) between category calls during item catalog sync.
    item_sync_interval_seconds: float = 3.0
    # Optional EMS row cap (0 = unlimited): marks category as maybe_truncated if reached.
    item_sync_row_cap: int = 0
    # Minimum age (seconds) before manual/daily refresh re-queries EMS for an item.
    price_min_age_seconds: float = 300.0
    # Delay (seconds) between sequential item-detail item-detail calls.
    price_detail_interval_seconds: float = 3.0
    # Maximum inventoryItemIds sent per purchasing.item_po_status.list call.
    price_interlock_batch_size: int = 100
    # Daily automatic price & interlock refresh for watched items.
    price_daily_enabled: bool = False
    price_daily_at: str = "06:00"
    platform_timezone: str = "Asia/Ho_Chi_Minh"
    # Days before an item_watch registration expires.
    watch_days: int = 30
    #: Days the login log (login_event) is kept.
    login_log_days: int = 180
    # E-mail domains a mail may go to (MAIL_ALLOWED_DOMAINS): mail never leaves the company.
    # Empty: no mail is sent.
    mail_domains: tuple[str, ...] = ()

    @property
    def is_development(self) -> bool:
        return self.env == "development"


def _load_auth(env: str) -> AuthSettings:
    d = AuthSettings()
    methods = tuple(dict.fromkeys(
        x.strip().lower() for x in (_env("PROCUREMENT_API_AUTH_MODE", "sso") or "sso").split(",") if x.strip()
    )) or ("sso",)
    if any(m not in ("sso", "windows") for m in methods):
        raise ValueError("PROCUREMENT_API_AUTH_MODE must be 'sso', 'windows' or 'sso,windows' (the 'dev' "
                         "login was removed). Without the real SSO, point the EMS and SSO settings at "
                         "ems-simulation.")
    domains = tuple(x.lower() for x in _env_list("PROCUREMENT_API_WINDOWS_DOMAINS"))
    if "windows" in methods and not domains:
        raise ValueError("The Windows login (PROCUREMENT_API_AUTH_MODE) needs PROCUREMENT_API_WINDOWS_DOMAINS "
                         "(the company's Windows domain, e.g. corp).")
    try:
        hours = int(_env("PROCUREMENT_API_SESSION_HOURS", str(d.session_hours)) or d.session_hours)
    except ValueError:
        hours = d.session_hours
    auth = AuthSettings(
        session_hours=max(hours, 1),
        mode=",".join(methods),
        windows_domains=domains,
        ems_base_url=(_env("EMS_BASE_URL", d.ems_base_url) or d.ems_base_url).rstrip("/"),
        ems_login_path=_env("PROCUREMENT_API_EMS_LOGIN_PATH", d.ems_login_path) or d.ems_login_path,
        edms_host=(_env("EDMS_HOST", d.edms_host) or d.edms_host).rstrip("/"),
        sso_host=(_env("EDMS_SSO_HOST", d.sso_host) or d.sso_host).rstrip("/"),
        sso_agent_url=_env("EDMS_WS_AGENT_URL", d.sso_agent_url) or d.sso_agent_url,
        ssoid_source=_env("PROCUREMENT_API_SSO_SSOID_SOURCE", "") or d.ssoid_source,
    )
    if env == "production" and (sim := simulator_hosts(auth)):
        raise ValueError(f"{', '.join(sim)} point at ems-simulation: not allowed when "
                         "PROCUREMENT_API_ENV=production (real EMS and SSO only).")
    return auth


def _number(name: str, default: N) -> N:
    """A number from the environment; a value that does not parse keeps the default."""
    try:
        return type(default)(_env(name, str(default)) or default)
    except ValueError:
        return default


def _api_keys(env: str) -> dict[str, ApiConsumer]:
    """The web's key and the admin key; development falls back to well-known dev keys."""
    api_key = _env("PROCUREMENT_API_KEY")
    admin_key = _env("PROCUREMENT_API_ADMIN_KEY")
    if env == "development":
        api_key = api_key or DEV_DEFAULT_API_KEY
        admin_key = admin_key or DEV_DEFAULT_ADMIN_KEY
    keys: dict[str, ApiConsumer] = {}
    if api_key:
        keys[api_key] = ApiConsumer("procurement-web")
    if admin_key:
        keys[admin_key] = ApiConsumer("admin", is_admin=True)
    return keys


def _default_role() -> str:
    default_role = (_env("PROCUREMENT_API_DEFAULT_ROLE", "VIEWER") or "VIEWER").upper()
    if default_role not in ROLES or default_role == "ADMIN":
        raise ValueError(
            f"PROCUREMENT_API_DEFAULT_ROLE must be one of {ROLES[1:]}, got '{default_role}'"
        )
    return default_role


def _load_llm(env: str, auth: EmsAuthConfig | None = None) -> LlmSettings:
    url = (_env("PROCUREMENT_API_LLM_URL", "") or "").strip()
    if env == "production" and (urlsplit(url).hostname or "").lower() in SIMULATOR_HOSTS:
        raise ValueError("PROCUREMENT_API_LLM_URL points at ems-simulation, which is refused with "
                         "PROCUREMENT_API_ENV=production (the company LLM service only).")
    return LlmSettings(
        url=url,
        model=(_env("PROCUREMENT_API_LLM_MODEL", "") or "").strip(),
        timeout_seconds=max(_number("PROCUREMENT_API_LLM_TIMEOUT", LlmSettings.timeout_seconds), 1.0),
        sso_login_url=(_env("PROCUREMENT_API_LLM_SSO_LOGIN_URL", "") or "").strip(),
        sso_check_url=(_env("PROCUREMENT_API_LLM_SSO_CHECK_URL", "") or "").strip(),
        sso=auth,
    )


def load_settings() -> Settings:
    """Build settings from the current environment (no caching)."""
    env = (_env("PROCUREMENT_API_ENV", "development") or "development").lower()
    keys = _api_keys(env)
    default_role = _default_role()

    item_sync_interval = _number("PROCUREMENT_API_ITEM_SYNC_INTERVAL", Settings.item_sync_interval_seconds)
    item_sync_row_cap = _number("PROCUREMENT_API_ITEM_SYNC_ROW_CAP", Settings.item_sync_row_cap)
    price_min_age = _number("PROCUREMENT_API_PRICE_MIN_AGE", Settings.price_min_age_seconds)
    price_detail_interval = _number("PROCUREMENT_API_PRICE_DETAIL_INTERVAL", Settings.price_detail_interval_seconds)
    price_batch_size = _number("PROCUREMENT_API_PRICE_INTERLOCK_BATCH_SIZE", Settings.price_interlock_batch_size)
    watch_days = _number("PROCUREMENT_API_WATCH_DAYS", Settings.watch_days)
    login_log_days = _number("PROCUREMENT_API_LOGIN_LOG_DAYS", Settings.login_log_days)

    price_daily_enabled = (
        (_env("PROCUREMENT_API_PRICE_DAILY_ENABLED", "false") or "false").lower() in _TRUE
    )
    price_daily_at = _env("PROCUREMENT_API_PRICE_DAILY_AT", Settings.price_daily_at) or Settings.price_daily_at
    platform_timezone = _env("PLATFORM_TIMEZONE", Settings.platform_timezone) or Settings.platform_timezone

    cors_origins = _env_list("PROCUREMENT_API_CORS_ORIGINS")
    auth = _load_auth(env)

    return Settings(
        super_admins=tuple(name.lower() for name in _env_list("PROCUREMENT_API_SUPER_ADMINS")),
        default_role=default_role,
        enforce_scopes=(_env("PROCUREMENT_API_ENFORCE_SCOPES", "1") or "1").strip().lower() not in ("0", "false", "no", "off"),
        call_log_dir=_env("EXTERNAL_CALL_LOG_DIR", "logs") or "logs",
        drawings_dir=_env("PROCUREMENT_API_DRAWINGS_DIR", Settings.drawings_dir)
        or Settings.drawings_dir,
        item_sync_interval_seconds=max(item_sync_interval, 0.0),
        item_sync_row_cap=max(item_sync_row_cap, 0),
        price_min_age_seconds=max(price_min_age, 0.0),
        price_detail_interval_seconds=max(price_detail_interval, 0.0),
        price_interlock_batch_size=max(1, min(price_batch_size, 100)),
        price_daily_enabled=price_daily_enabled,
        price_daily_at=price_daily_at,
        platform_timezone=platform_timezone,
        watch_days=max(watch_days, 1),
        login_log_days=max(login_log_days, 1),
        env=env,
        database_url=_env("PROCUREMENT_API_DATABASE_URL", Settings.database_url)
        or Settings.database_url,
        log_level=(_env("PROCUREMENT_API_LOG_LEVEL", "INFO") or "INFO").upper(),
        cors_origins=cors_origins,
        mail_domains=tuple(d.lower().lstrip("@") for d in _env_list("MAIL_ALLOWED_DOMAINS")),
        api_keys=keys,
        auth=auth,
        llm=_load_llm(env, auth),
        opsflow=OpsflowSettings(
            url=(_env("PROCUREMENT_API_OPSFLOW_URL", OpsflowSettings.url)
                 or OpsflowSettings.url).rstrip("/"),
            api_key=_env("PROCUREMENT_API_OPSFLOW_KEY", "")
            or (DEV_DEFAULT_OPSFLOW_KEY if env == "development" else ""),
            admin_api_key=_env("PROCUREMENT_API_OPSFLOW_ADMIN_KEY", "")
            or (DEV_DEFAULT_OPSFLOW_ADMIN_KEY if env == "development" else ""),
        ),
    )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Process-wide settings, read once."""
    return load_settings()
