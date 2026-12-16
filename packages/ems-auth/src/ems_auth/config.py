"""Where EMS and SSO are. Each service builds it from its own environment variables."""

from __future__ import annotations

from dataclasses import dataclass, field
from urllib.parse import urlsplit

from ems_auth.endpoints import ems_service_path, section


def default_ssoid_source() -> str:
    """Where EMS's start page hands the (encrypted, 32 hex) login id to the Nexacro app."""
    return str(section("ems")["login_id_source"])


def default_login_path() -> str:
    return ems_service_path(str(section("ems")["login_service"]))


@dataclass(frozen=True)
class EmsAuthConfig:
    # EMS: its login service gives the user profile for a login id.
    ems_base_url: str = "http://127.0.0.1:9000"
    ems_login_path: str = field(default_factory=default_login_path)
    # SSO (same variables as ops-workflow's EDMS auth: EDMS_HOST, EDMS_SSO_HOST, EDMS_WS_AGENT_URL).
    edms_host: str = "http://edms.example.corp:8080"
    sso_host: str = "http://im.example.corp:8088"
    sso_agent_url: str = "ws://127.0.0.1:28083/"
    # Where ssoId is read after the SSO exchange: "cookie:<NAME>" or "page:<URL>|<REGEX>".
    # A page URL starting with "/" is relative to ems_base_url.
    ssoid_source: str = field(default_factory=default_ssoid_source)
    timeout_seconds: float = 15.0


# Where ems-simulation runs: this PC, or its docker compose service. The simulated SSO agent
# listens on 28084 (the real agent on 28083).
SIMULATOR_HOSTS = frozenset({"127.0.0.1", "localhost", "::1", "ems-simulation"})
SIMULATED_AGENT_PORT = 28084


def simulator_hosts(config: EmsAuthConfig) -> list[str]:
    """The settings that point at ems-simulation (EMS or SSO), e.g. ``["EMS_BASE_URL"]``.
    A production service must have none: there EMS and SSO are the real ones."""
    found = []
    for name, url in (("EMS_BASE_URL", config.ems_base_url), ("EDMS_SSO_HOST", config.sso_host)):
        if (urlsplit(url).hostname or "").lower() in SIMULATOR_HOSTS:
            found.append(name)
    if urlsplit(config.sso_agent_url).port == SIMULATED_AGENT_PORT:
        found.append("EDMS_WS_AGENT_URL")
    return found


def agent_in_browser(config: EmsAuthConfig) -> bool:
    """The real agent runs on each user's machine, so the user's browser must ask it; the
    simulated agent runs beside ems-simulation, where the service asks it."""
    return urlsplit(config.sso_agent_url).port != SIMULATED_AGENT_PORT
