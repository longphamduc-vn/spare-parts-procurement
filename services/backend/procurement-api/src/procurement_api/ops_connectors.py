"""Reachability of the systems procurement-api depends on, for the Operations area.

The server checks, never the browser: a browser call would need the hosts and, for EMS, a login.
Each check is one GET on the configured base URL; any HTTP answer means the host is reachable
(EMS and SSO have no health route, so their status code is only shown). The answer names each
system by its logical name and never carries URLs or paths.
"""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass

import httpx
from ems_auth import calls
from ems_auth.config import simulator_hosts

from procurement_api.ops_models import ConnectorHealth
from procurement_api.settings import Settings

# A connector check waits at most this long: a host that answers later counts as down.
CHECK_TIMEOUT_SECONDS = 5.0


@dataclass(frozen=True)
class _Probe:
    name: str
    url: str
    simulated: bool
    # The engine has a health route: only 2xx is up. The others: any answer is up.
    strict: bool = False


def _probes(settings: Settings) -> list[_Probe]:
    auth = settings.auth
    sim = set(simulator_hosts(auth))
    return [
        _Probe("ops-workflow", f"{settings.opsflow.url}/health", simulated=False, strict=True),
        _Probe("ems", auth.ems_base_url, simulated="EMS_BASE_URL" in sim),
        _Probe("sso", auth.sso_host, simulated="EDMS_SSO_HOST" in sim),
        _Probe("edms", auth.edms_host, simulated="EDMS_SSO_HOST" in sim),
    ]


async def _check(client: httpx.AsyncClient, probe: _Probe) -> ConnectorHealth:
    since = calls.started()
    started = time.perf_counter()
    try:
        resp = await client.get(probe.url)
    except httpx.HTTPError as exc:
        calls.record("ops_connectors", probe.name, ok=False, since=since, error=type(exc).__name__)
        return ConnectorHealth(name=probe.name, simulated=probe.simulated, status="offline",
                               detail=type(exc).__name__)
    latency = round((time.perf_counter() - started) * 1000)
    up = resp.is_success if probe.strict else resp.status_code < 500
    calls.record("ops_connectors", probe.name, ok=up, since=since, status=resp.status_code)
    return ConnectorHealth(name=probe.name, simulated=probe.simulated,
                           status="online" if up else "error",
                           latency_ms=latency, http_status=resp.status_code)


class ConnectorChecker:
    """Checks every connector at once; a slow one does not hold up the others."""

    def __init__(self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._probes = _probes(settings)
        self._transport = transport

    async def check(self) -> list[ConnectorHealth]:
        async with httpx.AsyncClient(timeout=CHECK_TIMEOUT_SECONDS, transport=self._transport,
                                     follow_redirects=False) as client:
            return list(await asyncio.gather(*(_check(client, p) for p in self._probes)))
