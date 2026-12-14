"""Mails through the company webmail, sent by ops-workflow (scope ``mail:send``).

The mail leaves from the mailbox of the person logged in to SSO on ops-workflow's PC.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

import httpx
from ems_auth import calls

from procurement_api.errors import AppError

logger = logging.getLogger(__name__)


class OpsflowMail:
    def __init__(self, base_url: str, api_key: str, *, timeout_seconds: float = 90.0,
                 transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._timeout = timeout_seconds
        self._transport = transport
        self._http: httpx.AsyncClient | None = None
        self._http_loop: asyncio.AbstractEventLoop | None = None

    async def _shared_client(self) -> httpx.AsyncClient:
        loop = asyncio.get_running_loop()
        if self._http is None or self._http.is_closed or self._http_loop is not loop:
            self._http = httpx.AsyncClient(
                base_url=self.base_url,
                timeout=self._timeout,
                headers={"X-API-Key": self._api_key},
                transport=self._transport,
            )
            self._http_loop = loop
        return self._http

    async def aclose(self) -> None:
        if self._http is not None and not self._http.is_closed:
            await self._http.aclose()
        self._http = None
        self._http_loop = None

    async def send(self, body: dict[str, Any]) -> dict[str, Any]:
        since = calls.started()
        try:
            client = await self._shared_client()
            resp = await client.post("/api/v1/mail/send", json=body)
        except httpx.HTTPError as exc:
            calls.record("ops_workflow", "mail_send", ok=False, since=since, error=type(exc).__name__)
            raise AppError(f"ops-workflow is not reachable at {self.base_url}",
                           code="OPSFLOW_UNAVAILABLE", status_code=503) from exc
        calls.record("ops_workflow", "mail_send", ok=resp.status_code < 400, since=since,
                     status=resp.status_code)
        if resp.status_code in (401, 403):
            raise AppError("ops-workflow refused procurement-api's key (needs scope mail:send)",
                           code="OPSFLOW_FORBIDDEN", status_code=502)
        data = resp.json() if "json" in resp.headers.get("content-type", "") else {}
        if resp.status_code >= 400:
            raise AppError(data.get("detail") or f"Mail failed (HTTP {resp.status_code})",
                           code=data.get("code") or "MAIL_ERROR",
                           status_code=resp.status_code if resp.status_code in (422, 503) else 502)
        return data
