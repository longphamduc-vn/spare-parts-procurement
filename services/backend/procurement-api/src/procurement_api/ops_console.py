"""ops-workflow's operator API, for the Operations area of super admins (api/routes/ops.py).

The browser never calls ops-workflow: procurement-api checks the user (``ops.*`` permissions) and
calls the engine with its own admin key (PROCUREMENT_API_OPSFLOW_ADMIN_KEY), kept on the server.
Each call to ops-workflow is one line of the call log (system ``ops_workflow``).
"""

from __future__ import annotations

import asyncio
from typing import Any

import httpx
from ems_auth import calls

from procurement_api.errors import AppError, ConflictError, NotFoundError

API = "/api/v1"


def _engine_detail(resp: httpx.Response) -> str:
    """The engine's problem+json ``detail``, else its status line."""
    try:
        body = resp.json()
    except ValueError:
        return f"ops-workflow answered HTTP {resp.status_code}."
    detail = body.get("detail") if isinstance(body, dict) else None
    return str(detail) if detail else f"ops-workflow answered HTTP {resp.status_code}."


def _raise_for(resp: httpx.Response) -> None:
    """Map an engine error to the error procurement-web shows."""
    if resp.status_code < 400:
        return
    detail = _engine_detail(resp)
    if resp.status_code in (401, 403):
        raise AppError(
            "ops-workflow refused the operations key (PROCUREMENT_API_OPSFLOW_ADMIN_KEY needs the "
            "scopes workflows:read, workflows:reload, runs:read, runs:trigger, runs:delete, "
            "approvals:decide, database:read).",
            code="OPSFLOW_FORBIDDEN", status_code=502,
        )
    if resp.status_code == 404:
        raise NotFoundError(detail, code="OPS_NOT_FOUND")
    if resp.status_code == 409:
        raise ConflictError(detail, code="OPS_CONFLICT")
    if resp.status_code == 422:
        raise AppError(detail, code="OPS_INVALID", status_code=422)
    raise AppError(detail, code="OPSFLOW_ERROR", status_code=502)


class OpsConsole:
    """HTTP client of ops-workflow with the operations key. One shared client per event loop."""

    def __init__(
        self,
        base_url: str,
        api_key: str,
        *,
        timeout_seconds: float = 15.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._timeout = timeout_seconds
        self._transport = transport
        self._http: httpx.AsyncClient | None = None
        self._http_loop: asyncio.AbstractEventLoop | None = None

    @property
    def configured(self) -> bool:
        return bool(self._api_key)

    async def _client(self) -> httpx.AsyncClient:
        loop = asyncio.get_running_loop()
        if self._http is None or self._http.is_closed or self._http_loop is not loop:
            self._http = httpx.AsyncClient(
                base_url=self.base_url,
                headers={"X-API-Key": self._api_key},
                timeout=self._timeout,
                transport=self._transport,
            )
            self._http_loop = loop
        return self._http

    async def aclose(self) -> None:
        if self._http is not None and not self._http.is_closed:
            await self._http.aclose()
        self._http = None
        self._http_loop = None

    async def request(self, method: str, path: str, step: str, **kwargs: Any) -> httpx.Response:
        """Send one call; errors become ``AppError``. ``step`` names the call in the call log."""
        if not self.configured:
            raise AppError(
                "The operations console is not set up: set PROCUREMENT_API_OPSFLOW_ADMIN_KEY "
                "(an ops-workflow key with the operator scopes) and restart procurement-api.",
                code="OPS_CONSOLE_NOT_CONFIGURED", status_code=503,
            )
        client = await self._client()
        since = calls.started()
        try:
            resp = await client.request(method, path, **kwargs)
        except httpx.HTTPError as exc:
            calls.record("ops_workflow", step, ok=False, since=since, error=type(exc).__name__)
            raise AppError(
                f"ops-workflow is not reachable at {self.base_url} ({type(exc).__name__}). "
                "Start the engine (run.ps1 starts it).",
                code="OPSFLOW_UNAVAILABLE", status_code=503,
            ) from exc
        calls.record("ops_workflow", step, ok=resp.status_code < 400, since=since,
                     status=resp.status_code)
        _raise_for(resp)
        return resp

    async def get_json(self, path: str, step: str, params: dict[str, Any] | None = None) -> Any:
        """GET ``/api/v1<path>`` (or ``path`` itself when it is not under the API) as JSON."""
        url = path if path.startswith("/health") else f"{API}{path}"
        clean = {k: v for k, v in (params or {}).items() if v not in (None, "")}
        return (await self.request("GET", url, step, params=clean)).json()

    async def get_text(self, path: str, step: str) -> str:
        return (await self.request("GET", f"{API}{path}", step)).text

    async def send(self, method: str, path: str, step: str, *, body: Any = None,
                   headers: dict[str, str] | None = None) -> Any:
        """``method`` on ``/api/v1<path>`` with a JSON body; the JSON answer."""
        resp = await self.request(method, f"{API}{path}", step, json=body, headers=headers)
        return resp.json()

