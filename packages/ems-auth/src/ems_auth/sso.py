"""SSO login through the local SSO agent, as the SSO login page (WebSEAL) does in a browser:

1. open the start page (by default the EMS start page, ``ems.start_page`` of the endpoint map;
   without a session WebSEAL answers with its SSO login page),
2. ask the local agent (WebSocket, port 28083) for a token. It answers ``LOGOUT`` when no one
   is logged in to SSO on this machine,
3. exchange the token at ``<SSO_HOST><sso.exchange_path>?url=<start page>`` for the session
   cookies,
4. read the user's login id with the configured ``ssoid_source``. EMS's start page hands it to
   the Nexacro app (``application.addVariable(...)``). It is encrypted and is sent as is to
   the EMS login service.

Blocking (requests / websocket-client): call it from a worker thread.
The agent listens on the user's own machine: a service that logs users in from other machines
takes the token their browser got from it (``login(token=...)``) instead of step 2.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlsplit

import requests
import websocket

from ems_auth import calls
from ems_auth.config import EmsAuthConfig
from ems_auth.endpoints import section
from ems_auth.errors import LoginError

TokenFetcher = Callable[[], str]
SessionFactory = Callable[[], requests.Session]



def sso_login_page_mark() -> str:
    """Text of the SSO login form: the page we get when the SSO session is missing or not accepted."""
    return str(section("sso")["login_page_mark"])


# Domain of the example hosts in settings / .env.example.
PLACEHOLDER_HOST = "example.corp"


@dataclass
class StepTrace:
    """What one step did, for the diagnostic. Never holds cookie values or tokens."""

    step: str
    ok: bool
    detail: str = ""
    status_code: int | None = None
    url: str | None = None
    cookie_names: list[str] = field(default_factory=list)


@dataclass
class SsoResult:
    session: requests.Session
    sso_id: str


def parse_ssoid_source(source: str) -> tuple[str, str, str]:
    """``cookie:NAME`` -> ("cookie", NAME, "") ; ``page:URL|REGEX`` -> ("page", URL, REGEX)."""
    kind, _, rest = source.partition(":")
    kind = kind.strip().lower()
    if kind == "cookie" and rest.strip():
        return "cookie", rest.strip(), ""
    if kind == "page":
        url, sep, pattern = rest.partition("|")
        if url.strip() and sep and pattern:
            re.compile(pattern)  # fail early on a broken pattern
            return "page", url.strip(), pattern
    raise ValueError(
        "PROCUREMENT_API_SSO_SSOID_SOURCE must be 'cookie:<NAME>' or 'page:<URL>|<REGEX>'"
    )


def _strip_query(url: str) -> str:
    return url.split("?")[0]


class SsoClient:
    def __init__(
        self,
        settings: EmsAuthConfig,
        token_fetcher: TokenFetcher | None = None,
        session_factory: SessionFactory = requests.Session,
    ) -> None:
        self.s = settings
        self._fetch_token = token_fetcher or self._token_from_agent
        self._new_session = session_factory

    # -- configuration -----------------------------------------------------------------------

    def _resolve(self, url: str) -> str:
        return f"{self.s.ems_base_url}{url}" if url.startswith("/") else url

    def _source(self) -> tuple[str, str, str] | None:
        """The parsed ssoId source (page URL resolved), or None when unset or invalid."""
        if not self.s.ssoid_source:
            return None
        try:
            kind, where, pattern = parse_ssoid_source(self.s.ssoid_source)
        except (ValueError, re.error):
            return None
        return (kind, self._resolve(where), pattern) if kind == "page" else (kind, where, pattern)

    def start_url(self) -> str:
        """The page the SSO exchange returns to: the ssoId page, else EDMS."""
        source = self._source()
        if source and source[0] == "page":
            return source[1]
        return f"{self.s.edms_host}{section('sso')['edms_start_page']}"

    def agent_origin(self) -> str:
        """Origin sent to the agent: the start page's, as for the browser on the SSO login page."""
        parts = urlsplit(self.start_url())
        return f"{parts.scheme}://{parts.netloc}" if parts.scheme and parts.netloc else self.s.edms_host

    def agent_target(self) -> str:
        """What the agent is asked for (no secret): a token for this SSO server."""
        sso_host = self.s.sso_host.replace("http://", "").replace("https://", "")
        return str(section("sso")["agent_target"]).format(sso_host=sso_host)

    def agent_request(self) -> str:
        """The message the agent answers with a token (no secret)."""
        return f"API?args={self.agent_target()}{section('sso')['agent_query']}"

    def placeholder_settings(self) -> list[str]:
        """Settings still holding the example hosts of .env.example."""
        values = {"EDMS_SSO_HOST": self.s.sso_host, "EMS_BASE_URL": self.s.ems_base_url}
        source = self._source()
        if source is None or source[0] != "page":  # EDMS is the start page only then
            values["EDMS_HOST"] = self.s.edms_host
        return [name for name, value in values.items() if PLACEHOLDER_HOST in value]

    def system_of(self, url: str) -> str:
        """Which outside system a URL belongs to, for the call log."""
        host = urlsplit(url).netloc.lower()
        for name, base in (("sso_server", self.s.sso_host), ("ems", self.s.ems_base_url),
                           ("edms", self.s.edms_host)):
            if host and host == urlsplit(base).netloc.lower():
                return name
        return "other"

    def _log_http(
        self, step: str, url: str, since: float, resp: requests.Response | None,
        error: str | None = None, ok: bool | None = None,
    ) -> None:
        if resp is None:
            calls.record(self.system_of(url), step, ok=False, since=since, error=error)
            return
        calls.record(
            self.system_of(url), step, since=since, status=resp.status_code,
            ok=resp.status_code < 400 if ok is None else ok, error=error,
            http_requests=len(resp.history) + 1,
        )

    # -- steps -------------------------------------------------------------------------------

    def _token_from_agent(self) -> str:
        ws = websocket.create_connection(
            self.s.sso_agent_url,
            header={"Origin": self.agent_origin()},
            timeout=10,
        )
        try:
            ws.send(self.agent_request())
            token = ws.recv()
        finally:
            ws.close()
        if isinstance(token, bytes):
            token = token.decode("utf-8", errors="replace")
        return str(token or "").strip()

    def _cookie_names(self, session: requests.Session) -> list[str]:
        return sorted({c.name for c in session.cookies})

    def _open_start(self, session: requests.Session, url: str, trace: list[StepTrace]) -> None:
        since = calls.started()
        try:
            resp = session.get(url, timeout=self.s.timeout_seconds, allow_redirects=True)
        except requests.RequestException as exc:
            self._log_http("open_start", url, since, None, type(exc).__name__)
            trace.append(StepTrace("open_start", False, str(exc), url=url))
            raise LoginError(
                "SSO_START_UNREACHABLE",
                f"Cannot reach {_strip_query(url)}: {exc}",
                status_code=502,
                step="open_start",
            ) from exc
        self._log_http("open_start", url, since, resp)
        detail = "SSO login page (no session yet)" if sso_login_page_mark() in resp.text else ""
        trace.append(
            StepTrace("open_start", True, detail, status_code=resp.status_code,
                      url=_strip_query(resp.url), cookie_names=self._cookie_names(session))
        )

    def _get_token(self, trace: list[StepTrace]) -> str:
        since = calls.started()
        try:
            token = self._fetch_token()
        except Exception as exc:  # connection refused, timeout, handshake rejected
            calls.record("sso_agent", "sso_token", ok=False, since=since,
                            error=type(exc).__name__)
            trace.append(StepTrace("sso_agent", False, str(exc), url=self.s.sso_agent_url))
            raise LoginError(
                "SSO_AGENT_UNAVAILABLE",
                "The SSO agent on this computer does not answer "
                f"({self.s.sso_agent_url}). Start the SSO program and log in, then retry.",
                status_code=503,
                step="sso_agent",
            ) from exc
        # The agent answers the literal "LOGOUT" when it has no SSO session for the asked server.
        refused = not token or token.upper() == "LOGOUT"
        calls.record("sso_agent", "sso_token", ok=not refused, since=since,
                        error=("LOGOUT" if token else "EMPTY_TOKEN") if refused else None)
        if refused:
            detail = ("agent says LOGOUT" if token else "empty token") + (
                f" (asked {self.agent_target()}, Origin {self.agent_origin()})"
            )
            placeholders = self.placeholder_settings()
            if placeholders:
                detail += f"; still the .env.example value: {', '.join(placeholders)}"
                trace.append(StepTrace("sso_agent", False, detail, url=self.s.sso_agent_url))
                raise LoginError(
                    "SSO_CONFIG_PLACEHOLDER",
                    f"{', '.join(placeholders)} still hold the example host of .env.example: "
                    "set the real hosts in .env and restart the service.",
                    status_code=503,
                    step="sso_agent",
                )
            trace.append(StepTrace("sso_agent", False, detail, url=self.s.sso_agent_url))
            raise LoginError(
                "SSO_NOT_LOGGED_IN",
                "The SSO agent returned no token: log in to SSO on this computer, then retry.",
                status_code=401,
                step="sso_agent",
            )
        trace.append(StepTrace("sso_agent", True, f"token received ({len(token)} chars)"))
        return token

    def _exchange(
        self, session: requests.Session, token: str, start: str, trace: list[StepTrace]
    ) -> requests.Response:
        url = f"{self.s.sso_host}{section('sso')['exchange_path']}"
        since = calls.started()
        try:
            resp = session.get(url, params={"url": start, "token": token}, allow_redirects=True,
                               timeout=self.s.timeout_seconds)
        except requests.RequestException as exc:
            self._log_http("exchange_token", url, since, None, type(exc).__name__)
            trace.append(StepTrace("exchange_token", False, str(exc), url=url))
            raise LoginError(
                "SSO_EXCHANGE_FAILED", f"Token exchange failed: {exc}", status_code=502,
                step="exchange_token",
            ) from exc
        ok = resp.status_code < 400
        self._log_http("exchange_token", url, since, resp)
        trace.append(
            StepTrace("exchange_token", ok, status_code=resp.status_code,
                      url=_strip_query(resp.url), cookie_names=self._cookie_names(session))
        )
        if not ok:
            # The exchange follows its redirect: a failing start page must not look like an SSO error.
            detail = (
                f"The token exchange redirected to {_strip_query(resp.url)}, "
                f"which answered HTTP {resp.status_code}: check that page's path."
                if resp.history
                else f"SSO server answered HTTP {resp.status_code} to the token exchange."
            )
            raise LoginError(
                "SSO_EXCHANGE_FAILED",
                detail,
                status_code=502,
                step="exchange_token",
            )
        return resp

    def _sso_id_from_page(
        self, session: requests.Session, url: str, pattern: str,
        landed: requests.Response | None, trace: list[StepTrace],
    ) -> str:
        # The exchange redirects back to the start page: reuse it instead of loading it again.
        resp = landed if landed is not None and _strip_query(landed.url) == _strip_query(url) else None
        if resp is None:
            since = calls.started()
            try:
                resp = session.get(url, timeout=self.s.timeout_seconds, allow_redirects=True)
            except requests.RequestException as exc:
                self._log_http("sso_id_page", url, since, None, type(exc).__name__)
                trace.append(StepTrace("sso_id", False, str(exc), url=url))
                return ""
            self._log_http("sso_id_page", url, since, resp)
        match = re.search(pattern, resp.text)
        value = (match.group(1) if match.groups() else match.group(0)) if match else ""
        if value:
            detail = "pattern matched"
        elif sso_login_page_mark() in resp.text:
            detail = "got the SSO login page: the SSO session was not accepted"
        else:
            detail = "pattern not found in page"
        trace.append(StepTrace("sso_id", bool(value), detail, status_code=resp.status_code,
                               url=_strip_query(resp.url)))
        return value

    def _sso_id(
        self, session: requests.Session, landed: requests.Response | None, trace: list[StepTrace]
    ) -> str:
        if not self.s.ssoid_source:
            trace.append(StepTrace("sso_id", False, "PROCUREMENT_API_SSO_SSOID_SOURCE is empty"))
            raise LoginError(
                "SSOID_SOURCE_NOT_CONFIGURED",
                "SSO worked but the ssoId source is not configured "
                "(PROCUREMENT_API_SSO_SSOID_SOURCE). Run the SSO diagnostic to find it.",
                status_code=503,
                step="sso_id",
            )
        try:
            parse_ssoid_source(self.s.ssoid_source)
        except (ValueError, re.error) as exc:
            trace.append(StepTrace("sso_id", False, str(exc)))
            raise LoginError(
                "SSOID_SOURCE_INVALID", str(exc), status_code=503, step="sso_id"
            ) from exc
        kind, where, pattern = self._source() or ("", "", "")
        if kind == "cookie":
            value = next((c.value or "" for c in session.cookies if c.name == where), "")
            trace.append(StepTrace("sso_id", bool(value), f"cookie {where}"
                                   + ("" if value else " not found"),
                                   cookie_names=self._cookie_names(session)))
        else:
            value = self._sso_id_from_page(session, where, pattern, landed, trace)
        value = value.strip()
        if not value:
            raise LoginError(
                "SSOID_NOT_FOUND",
                "SSO worked but no ssoId was found with PROCUREMENT_API_SSO_SSOID_SOURCE "
                f"('{self.s.ssoid_source}').",
                status_code=502,
                step="sso_id",
            )
        return value

    # -- public ------------------------------------------------------------------------------

    def login(self, trace: list[StepTrace] | None = None, token: str | None = None) -> SsoResult:
        """``token``: one the user's browser got from the agent on the user's machine; without
        it the agent of this machine is asked."""
        trace = trace if trace is not None else []
        session = self._new_session()
        start = self.start_url()
        self._open_start(session, start, trace)
        if token:
            trace.append(StepTrace("sso_agent", True, "token from the browser"))
        else:
            token = self._get_token(trace)
        landed = self._exchange(session, token, start, trace)
        return SsoResult(session=session, sso_id=self._sso_id(session, landed, trace))

    def open_session(self, start: str, trace: list[StepTrace] | None = None) -> requests.Session:
        """SSO cookies for another system behind the same SSO (e.g. FDM / Windchill).

        Same steps as :meth:`login` with ``start`` as the page to return to, without the ssoId.
        """
        trace = trace if trace is not None else []
        session = self._new_session()
        self._open_start(session, start, trace)
        token = self._get_token(trace)
        self._exchange(session, token, start, trace)
        return session

    def diagnose(self) -> dict[str, Any]:
        trace: list[StepTrace] = []
        try:
            result = self.login(trace)
            outcome: dict[str, Any] = {"ok": True, "sso_id": result.sso_id}
        except LoginError as exc:
            outcome = {"ok": False, "code": exc.code, "detail": exc.detail}
        outcome["steps"] = [t.__dict__ for t in trace]
        return outcome
