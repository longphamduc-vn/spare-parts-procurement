"""Nexacro Platform connector supporting XML wire format, session management, and in-body error detection."""

from __future__ import annotations

import asyncio
import logging
import os
import time
from typing import Any, Literal

import httpx

from opsflow import call_log
from opsflow.connectors.base import Connector
from opsflow.connectors.nexacro.codec_xml import deserialize_xml, serialize_xml
from opsflow.connectors.nexacro.ems_session import SharedEmsSession, get_ems_session
from opsflow.connectors.nexacro.session import NexacroSession
from opsflow.connectors.registry import register_connector
from opsflow.core.models import ErrorInfo, Result
from opsflow.metrics import GLOBAL_METRICS

logger = logging.getLogger(__name__)

ErrorKind = Literal["timeout", "network", "auth", "business", "validation", "internal"]

# "@session.<field>" in params / in_datasets: that field of the EMS user the engine's session is
# logged in as (auth type "ems"), e.g. _ems_userId: "@session.user_id". No ssoId.
SESSION_PREFIX = "@session."
SESSION_FIELDS = (
    "user_id", "organization_id", "employee_number", "employee_name", "department_code",
    "department_name", "responsibility_id",
)

# Seconds to wait for an EMS answer. A month list of the real EMS takes longer than 30 s.
DEFAULT_TIMEOUT_SECONDS = 120.0


def default_timeout() -> float:
    """``EMS_TIMEOUT_SECONDS``, else ``DEFAULT_TIMEOUT_SECONDS``; a bad value is ignored."""
    raw = os.getenv("EMS_TIMEOUT_SECONDS", "").strip()
    try:
        value = float(raw)
    except ValueError:
        return DEFAULT_TIMEOUT_SECONDS
    return value if value > 0 else DEFAULT_TIMEOUT_SECONDS


def timeout_message(url: str, exc: httpx.TimeoutException, seconds: float) -> str:
    """Says whether EMS could not be reached or did not answer in time."""
    if isinstance(exc, httpx.ConnectTimeout | httpx.PoolTimeout):
        return f"Could not connect to EMS within {seconds:g} s: {url}"
    return f"EMS did not answer within {seconds:g} s (EMS_TIMEOUT_SECONDS): {url}"


def fill_session_values(value: Any, user: Any) -> Any:
    """``value`` with every "@session.<field>" string replaced by the user's field."""
    if isinstance(value, str):
        if value.startswith(SESSION_PREFIX):
            field = value[len(SESSION_PREFIX):]
            if field not in SESSION_FIELDS:
                raise ValueError(
                    f"Unknown '{value}': use {', '.join(SESSION_PREFIX + f for f in SESSION_FIELDS)}"
                )
            return str(getattr(user, field, "") or "")
        return value
    if isinstance(value, dict):
        return {k: fill_session_values(v, user) for k, v in value.items()}
    if isinstance(value, list):
        return [fill_session_values(v, user) for v in value]
    return value


def _safe_cookies_dict(cookies: Any) -> dict[str, str]:
    """Safely extract cookies to a dict without raising CookieConflict on duplicate cookie names."""
    if not cookies:
        return {}
    res: dict[str, str] = {}
    jar = getattr(cookies, "jar", None)
    if jar is not None:
        for c in jar:
            res[c.name] = c.value
    elif isinstance(cookies, dict):
        return dict(cookies)
    return res


def service_path(operation: str) -> str:
    """Path of an EMS service: workflows name it logically (``purchasing.item.popup_retrieve``) and
    the endpoint map of ems-auth gives the path; a path or a URL is used as it is."""
    try:
        from ems_auth.endpoints import ems_service_path
    except ImportError:  # ems-auth not installed: only the neutral paths of ems-simulation exist
        if operation.startswith("/") or "://" in operation:
            return operation
        return f"/ems/{operation.replace('.', '/')}.do"
    return ems_service_path(operation)


@register_connector("nexacro")
class NexacroConnector(Connector):
    """Connector for legacy Nexacro EMS applications with read-only security invariants.

    Login (``auth``):

    * ``{type: ems}``: the service's EMS session (SSO, see ``ems_session``), shared by every
      run; logged in again only when EMS rejects it. ``limits.max_concurrent`` still applies
      to the run, ``OPSFLOW_EMS_MAX_CONCURRENT`` to the whole service.
    * ``{login_url, username, password}``: user / password login of this run (simulator).
    * none: no login (e.g. a ``Cookie`` header).
    """

    def __init__(
        self,
        name: str,
        base_url: str = "",
        format: str = "xml",
        allowed_services: list[str] | None = None,
        auth: dict[str, Any] | None = None,
        limits: dict[str, Any] | None = None,
        timeout: float | None = None,
        **kwargs: Any,
    ) -> None:
        self.name = name
        self.base_url = base_url.rstrip("/")
        self.format = format.lower()
        self.allowed_services = set(allowed_services or [])
        self.auth_config = auth or {}
        self.limits = limits or {}
        self.timeout = float(timeout) if timeout else default_timeout()

        # Concurrency & rate limiting
        max_concurrent = int(self.limits.get("max_concurrent", 3))
        self._semaphore = asyncio.Semaphore(max_concurrent)

        min_interval_val = self.limits.get("min_interval", "0ms")
        self.min_interval_sec = 0.0
        if isinstance(min_interval_val, str) and min_interval_val.endswith("ms"):
            self.min_interval_sec = float(min_interval_val[:-2]) / 1000.0

        self._last_call_time = 0.0

        # SSL, redirect, and header options for connecting to real EMS environments
        verify_ssl = kwargs.get("verify_ssl", kwargs.get("verify", True))
        if os.getenv("OPSFLOW_INSECURE_SKIP_VERIFY", "").strip().lower() in ("1", "true", "yes"):
            verify_ssl = False

        follow_redirects = kwargs.get("follow_redirects", True)
        custom_headers = kwargs.get("headers") or {}

        req_headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) NexacroPlatform/17.0 (EMS Client)",
            "Accept": "*/*",
        }
        req_headers.update(custom_headers)

        self.client = httpx.AsyncClient(
            base_url=self.base_url,
            timeout=self.timeout,
            verify=verify_ssl,
            follow_redirects=follow_redirects,
            headers=req_headers,
        )

        # The service's shared EMS session (auth type "ems"), and the generation of it whose
        # cookies this run's client holds.
        self._ems: SharedEmsSession | None = None
        self._ems_generation = 0
        if str(self.auth_config.get("type", "")).lower() == "ems":
            self._ems = get_ems_session(self.base_url)
            self.auth_config = {}

        self.session = NexacroSession(
            client=self.client,
            login_url=self.auth_config.get("login_url", "/login.do"),
            username=self.auth_config.get("username", ""),
            password=self.auth_config.get("password", ""),
            session_ttl=self.auth_config.get("session_ttl", "20m"),
            format_type=self.format,
        )

    async def authenticate(self) -> None:
        """Explicitly authenticate the connector session."""
        await self._login("login")

    async def _login(self, step: str) -> None:
        """Log in to EMS (``login`` or ``relogin``), logging the call; raises on failure."""
        since = call_log.started()
        if step == "relogin":
            GLOBAL_METRICS.record_session_relogin(self.name)
        try:
            await self.session.authenticate()
        except Exception as exc:
            call_log.record("ems", step, ok=False, since=since, error=type(exc).__name__)
            raise
        call_log.record("ems", step, ok=True, since=since)
        self.client.cookies.update(self.session.cookies)

    async def call(self, operation: str, params: dict[str, Any]) -> Result:
        """Invoke an operation on the Nexacro server enforcing allow-list, rate limits, and in-body error checks."""
        # Invariant 5: allowed_services allow-list enforcement
        if operation not in self.allowed_services:
            return Result(
                ok=False,
                error=ErrorInfo(
                    kind="validation",
                    code="FORBIDDEN_OPERATION",
                    message=f"Operation '{operation}' rejected: not in allowed_services for connector '{self.name}'.",
                    retryable=False,
                ),
            )

        if self._ems is not None:
            async with self._semaphore, self._ems.limit():
                return await self._call_with_ems(self._ems, operation, params)

        async with self._semaphore:
            # Automatic authentication on first call or TTL expiration
            if self.auth_config and self.session.is_expired():
                try:
                    await self._login("login")
                except Exception as exc:
                    return Result(
                        ok=False,
                        error=ErrorInfo(
                            kind="auth",
                            code="LOGIN_FAILED",
                            message=f"Session authentication failed: {exc}",
                            retryable=True,
                        ),
                    )

            await self._wait_min_interval()

            # Execute HTTP request with auto re-login attempt on auth error
            result = await self._send_request(operation, params)

            # Auto re-login once if in-body auth or session error is returned
            if not result.ok and result.error and result.error.kind == "auth":
                try:
                    self.session.invalidate()
                    await self._login("relogin")
                    result = await self._send_request(operation, params)
                except Exception:
                    # The caller still gets the first auth error; the relogin failure is only logged.
                    logger.warning("Nexacro relogin for %s failed", operation, exc_info=True)

            return result

    async def _wait_min_interval(self) -> None:
        elapsed = time.monotonic() - self._last_call_time
        if elapsed < self.min_interval_sec:
            await asyncio.sleep(self.min_interval_sec - elapsed)

    async def _call_with_ems(
        self, ems: SharedEmsSession, operation: str, params: dict[str, Any]
    ) -> Result:
        """Call with the service's EMS session; when EMS rejects it, renew it once and retry."""
        from ems_auth import LoginError

        try:
            state = await ems.current()
        except LoginError as exc:
            return self._ems_login_failed(exc)
        try:
            request = fill_session_values(params, state.user)
        except ValueError as exc:
            return Result(ok=False, error=ErrorInfo(kind="validation", code="UNKNOWN_SESSION_VALUE",
                                                    message=str(exc), retryable=False))
        self._use_ems_cookies(state)

        await self._wait_min_interval()
        result = await self._send_request(operation, request)
        if result.ok or not result.error or result.error.kind != "auth":
            return result

        GLOBAL_METRICS.record_session_relogin(self.name)
        try:
            state = await ems.renew(self._ems_generation)
        except LoginError as exc:
            return self._ems_login_failed(exc)
        self._use_ems_cookies(state)
        await self._wait_min_interval()
        return await self._send_request(operation, fill_session_values(params, state.user))

    def _use_ems_cookies(self, state: Any) -> None:
        """Put the session's cookies in this run's client (once per login)."""
        if state.generation == self._ems_generation:
            return
        self.client.cookies.clear()
        for cookie in state.cookies:
            self.client.cookies.jar.set_cookie(cookie)
        self._ems_generation = state.generation

    def _ems_login_failed(self, exc: Any) -> Result:
        return Result(
            ok=False,
            error=ErrorInfo(
                kind="auth",
                code=exc.code,
                message=f"EMS login failed ({exc.step}): {exc.detail}",
                # The session waits before the next login: retrying the step now cannot help.
                retryable=False,
            ),
        )

    async def _send_request(self, operation: str, params: dict[str, Any]) -> Result:
        """Send one request, then log it (call log, /metrics)."""
        since = call_log.started()
        result = await self._post(operation, params)
        meta = result.meta or {}
        status = meta.get("status_code")
        call_log.record(
            "ems",
            operation.rstrip("/").rsplit("/", 1)[-1] or operation,
            ok=result.ok,
            since=since,
            status=status if isinstance(status, int) else None,
            error=result.error.code if result.error else None,
            http_requests=int(meta.get("http_requests", 1)),
        )
        GLOBAL_METRICS.record_connector_call(
            self.name,
            "ok" if result.ok else (result.error.kind if result.error else "error"),
            time.perf_counter() - since,
        )
        return result

    async def _post(self, operation: str, params: dict[str, Any]) -> Result:
        """Send wire request and parse in-body Nexacro response."""
        from opsflow.core.logger import (
            WireRequest,
            WireResponse,
            dev_log_wire_request,
            dev_log_wire_response,
        )

        in_datasets = params.get("in_datasets") or {}
        req_params = params.get("params") or {}

        payload = serialize_xml(parameters=req_params, datasets=in_datasets)
        path = service_path(operation)
        url = path if path.startswith("http") else f"{self.base_url}/{path.lstrip('/')}"

        headers = {"Content-Type": "text/xml; charset=UTF-8"}
        dev_log_wire_request(WireRequest(
            connector=self.name,
            method="POST",
            url=url,
            headers=headers,
            cookies=_safe_cookies_dict(self.client.cookies),
            body=payload,
            op=operation,
        ))

        start_t = time.monotonic()
        try:
            response = await self.client.post(
                url,
                content=payload,
                headers=headers,
            )
            self._last_call_time = time.monotonic()
            latency_ms = int((self._last_call_time - start_t) * 1000)

            dev_log_wire_response(WireResponse(
                connector=self.name,
                status_code=response.status_code,
                headers=dict(response.headers),
                body=response.text,
                latency_ms=latency_ms,
                op=operation,
                url=url,
            ))

            # Check transport/HTTP-level error
            if response.status_code >= 400:
                is_retryable = response.status_code in (408, 429, 500, 502, 503, 504)
                http_kind: ErrorKind = "network" if response.status_code >= 500 else "business"
                if response.status_code in (401, 403):
                    http_kind = "auth"
                preview = response.text[:300].replace("\n", " ")
                return Result(
                    ok=False,
                    error=ErrorInfo(
                        kind=http_kind,
                        code=str(response.status_code),
                        message=f"HTTP {response.status_code}: {preview}",
                        retryable=is_retryable,
                    ),
                    meta={"latency_ms": latency_ms, "status_code": response.status_code, "raw_response": response.text[:2000]},
                )

            # An expired or missing EMS session is answered with the HTML login / SSO page.
            # It must not be parsed: the XML parser reads it as an empty (successful) result.
            head = response.text[:1000].lstrip().lower()
            if head.startswith("<!doctype html") or ("<html" in head and "nexacroplatform" not in head):
                return Result(
                    ok=False,
                    error=ErrorInfo(
                        kind="auth",
                        code="NOT_LOGGED_IN",
                        message=(
                            f"EMS returned an HTML page instead of data for {operation}: the EMS session is not "
                            "logged in or has expired. "
                            + ("Logging in again (SSO) did not help." if self._ems is not None else
                               "Use the connector's 'auth: {type: ems}' (SSO login), or log in to EMS in the "
                               "browser and update the session cookie (EMS_SESSION_COOKIE).")
                        ),
                        retryable=False,
                    ),
                    meta={"latency_ms": latency_ms, "status_code": response.status_code},
                )

            # In-body error detection (Section 6.3)
            try:
                resp_params, datasets = deserialize_xml(response.text)
            except Exception as exc:
                preview = response.text[:500].replace("\n", " ")
                return Result(
                    ok=False,
                    error=ErrorInfo(
                        kind="validation",
                        code="INVALID_XML_RESPONSE",
                        message=f"Server returned non-XML response (HTTP {response.status_code}): {exc}. Response preview: {preview}",
                        retryable=False,
                    ),
                    meta={"latency_ms": latency_ms, "status_code": response.status_code, "raw_response": response.text[:2000]},
                )

            error_code = resp_params.get("ErrorCode") or resp_params.get("errorCode", "0")
            error_msg = resp_params.get("ErrorMsg") or resp_params.get("errorMsg", "OK")

            # Nexacro & EMS convention: "0" and "1" represent successful executions
            if str(error_code) not in ("0", "1"):
                # Determine if error is authentication/session related
                is_auth_error = (
                    str(error_code) in ("-9999", "-9000", "SESSION_TIMEOUT", "AUTH_FAIL")
                    or "session" in error_msg.lower()
                    or "login" in error_msg.lower()
                )
                err_kind: ErrorKind = "auth" if is_auth_error else "business"
                return Result(
                    ok=False,
                    error=ErrorInfo(
                        kind=err_kind,
                        code=str(error_code),
                        message=error_msg,
                        retryable=is_auth_error,
                    ),
                    meta={"parameters": resp_params, "latency_ms": latency_ms,
                          "status_code": response.status_code,
                          "http_requests": len(response.history) + 1},
                )

            # Successful response
            return Result(
                ok=True,
                data=datasets,
                meta={"parameters": resp_params, "latency_ms": latency_ms,
                      "status_code": response.status_code,
                      "http_requests": len(response.history) + 1},
            )

        except httpx.TimeoutException as exc:
            return Result(
                ok=False,
                error=ErrorInfo(
                    kind="timeout",
                    code="TIMEOUT",
                    message=timeout_message(url, exc, self.timeout),
                    retryable=True,
                ),
            )
        except httpx.ConnectError as exc:
            err_msg = str(exc)
            hint = ""
            if "CERTIFICATE_VERIFY_FAILED" in err_msg or "certificate verify failed" in err_msg.lower():
                hint = " [HINT: SSL certificate verification failed. If your real EMS uses an internal/self-signed cert, set 'verify_ssl: false' in the connector config or set OPSFLOW_INSECURE_SKIP_VERIFY=1]"
            return Result(
                ok=False,
                error=ErrorInfo(
                    kind="network",
                    code="CONNECT_ERROR",
                    message=f"Nexacro connection failed to {url}: {exc}{hint}",
                    retryable=True,
                ),
            )
        except httpx.RequestError as exc:
            return Result(
                ok=False,
                error=ErrorInfo(
                    kind="network",
                    code="NETWORK_ERROR",
                    message=f"Nexacro network communication error connecting to {url}: {exc}",
                    retryable=True,
                ),
            )

    async def health_check(self) -> bool:
        if self._ems is not None:
            return bool(self._ems.session.status()["logged_in"])
        try:
            return not self.session.is_expired()
        except Exception:
            return False

    async def close(self) -> None:
        await self.client.aclose()
