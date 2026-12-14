"""FDM (Windchill PLM) drawings of a Qcode, logged in with the service's SSO.

1. ``POST <FDM_SEARCH_PATH>`` (``fdm.search_form`` of the endpoint map) -> JSON rows; CAD rows skipped.
2. ``GET <fdm.detail_path of the endpoint map>`` -> the ``.../viewContent/...`` link.
3. ``GET`` that link -> the file.

Settings: ``FDM_BASE_URL`` (default http://fdm.example.corp:8008), ``FDM_SEARCH_PATH`` (required),
``FDM_LOGIN_PATH`` (a page FDM serves on GET, where the SSO login returns; empty = the search path),
``FDM_SITE``, ``FDM_FAB`` (default: ``fdm.site`` / ``fdm.fab`` of the endpoint map), and the SSO
variables of ems_session
(``EDMS_SSO_HOST``, ``EDMS_WS_AGENT_URL``). Blocking (requests): call from a worker thread.
"""

from __future__ import annotations

import html
import os
import re
import threading
from dataclasses import dataclass
from typing import Any

import requests

from opsflow.core.errors import OpsflowError

_VIEW_LINK = re.compile(r'href=["\']([^"\']*viewContent/[^"\']+)["\']')
_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
       "(KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36")


class FdmError(OpsflowError):
    def __init__(self, code: str, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code


@dataclass(frozen=True)
class Drawing:
    drawing_no: str
    drawing_oid: str
    fab_oid: str
    folder_path: str
    file_name: str
    type_name: str

    def as_dict(self) -> dict[str, str]:
        return dict(self.__dict__)


@dataclass(frozen=True)
class DrawingFile:
    content: bytes
    content_type: str
    file_name: str


class _LoggedOut(Exception):
    """FDM answered with the SSO login page: the session is gone."""


def _fdm_names() -> dict[str, Any]:
    from ems_auth.endpoints import section

    return section("fdm")


def _sso_mark() -> str:
    from ems_auth.sso import sso_login_page_mark

    return sso_login_page_mark()


def _env(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


class FdmClient:
    def __init__(self) -> None:
        self.base_url = _env("FDM_BASE_URL", "http://fdm.example.corp:8008").rstrip("/")
        self.search_path = _env("FDM_SEARCH_PATH")
        # The SSO token exchange ends with a GET of this page: the search path only takes POST (405).
        self.login_path = _env("FDM_LOGIN_PATH") or self.search_path
        names = _fdm_names()
        self.site = _env("FDM_SITE", str(names["site"]))
        self.fab = _env("FDM_FAB", str(names["fab"]))
        self.timeout = float(_env("FDM_TIMEOUT_SECONDS", "40"))
        self._session: requests.Session | None = None
        self._lock = threading.Lock()

    # -- session -----------------------------------------------------------------------------

    def _login(self) -> requests.Session:
        try:
            from ems_auth import EmsAuthConfig
            from ems_auth.errors import LoginError
            from ems_auth.sso import SsoClient
        except ImportError as exc:  # pragma: no cover - depends on the venv
            raise FdmError("FDM_SSO_UNAVAILABLE", "FDM login needs the ems-auth package") from exc
        d = EmsAuthConfig()
        config = EmsAuthConfig(
            sso_host=_env("EDMS_SSO_HOST", d.sso_host).rstrip("/"),
            sso_agent_url=_env("EDMS_WS_AGENT_URL", d.sso_agent_url),
            ssoid_source="",
        )
        try:
            session = SsoClient(config).open_session(f"{self.base_url}{self.login_path}")
        except LoginError as exc:
            raise FdmError(f"FDM_{exc.code}", f"FDM SSO login failed: {exc.detail}") from exc
        session.headers["User-Agent"] = _UA
        return session

    def _with_session(self, fn: Any) -> Any:
        """Run ``fn(session)``; log in again once when FDM shows the SSO login page."""
        for attempt in (1, 2):
            with self._lock:
                if self._session is None:
                    self._session = self._login()
                session = self._session
            try:
                return fn(session)
            except _LoggedOut:
                with self._lock:
                    if self._session is session:
                        self._session = None
                if attempt == 2:
                    raise FdmError("FDM_LOGGED_OUT",
                                   "FDM keeps answering with the SSO login page") from None
            except requests.RequestException as exc:
                raise FdmError("FDM_UNREACHABLE", f"FDM request failed: {type(exc).__name__}") from exc
        raise AssertionError("unreachable")

    @staticmethod
    def _check(resp: requests.Response) -> None:
        if "text/html" in resp.headers.get("Content-Type", "") and _sso_mark() in resp.text:
            raise _LoggedOut
        if resp.status_code >= 400:
            raise FdmError("FDM_HTTP_ERROR", f"FDM answered HTTP {resp.status_code}")

    # -- operations --------------------------------------------------------------------------

    def search(self, qcode: str) -> list[Drawing]:
        """Non-CAD drawings of a Qcode (latest version)."""
        if not self.search_path:
            raise FdmError("FDM_NOT_CONFIGURED", "FDM_SEARCH_PATH is not set", status_code=503)
        url = f"{self.base_url}{self.search_path}"
        names = _fdm_names()
        values = {"site": self.site, "fab": self.fab, "qcode": qcode}
        payload = {k: str(v).format(**values) for k, v in names["search_form"].items()}
        keys = names["result_keys"]

        def run(s: requests.Session) -> list[Drawing]:
            resp = s.post(url, data=payload, timeout=self.timeout)
            self._check(resp)
            try:
                rows = resp.json().get(names["result_list"]) or []
            except ValueError as exc:
                if _sso_mark() in resp.text:
                    raise _LoggedOut from exc
                raise FdmError("FDM_BAD_RESPONSE", "FDM search did not answer JSON") from exc
            out = []
            for r in rows:
                if str(r.get(keys["type"], "")).upper() == "CAD" or not r.get(keys["id"]):
                    continue
                out.append(Drawing(
                    drawing_no=str(r.get(keys["number"], "")), drawing_oid=str(r[keys["id"]]),
                    fab_oid=str(r.get(keys["fab"]) or self.fab), folder_path=str(r.get(keys["folder"], "")),
                    file_name=str(r.get(keys["file"], "")), type_name=str(r.get(keys["type"], "")),
                ))
            return out

        return self._with_session(run)  # type: ignore[no-any-return]

    def fetch(self, drawing_oid: str, fab_oid: str, folder_path: str) -> DrawingFile:
        """The attached file of a drawing (link read from its detail page)."""
        names = _fdm_names()
        detail_url = f"{self.base_url}{names['detail_path']}"
        p = names["detail_params"]
        query = {p["id"]: drawing_oid, p["fab"]: fab_oid, p["folder"]: folder_path, **names["detail_extra"]}

        def run(s: requests.Session) -> DrawingFile:
            resp = s.get(detail_url, params=query,
                         headers={"Referer": f"{self.base_url}{self.search_path}"},
                         timeout=self.timeout)
            self._check(resp)
            match = _VIEW_LINK.search(resp.text)
            if not match:
                raise FdmError("FDM_NO_FILE", "No attached file link on the drawing's detail page",
                               status_code=404)
            link = html.unescape(match.group(1))
            if not link.startswith("http"):
                link = f"{self.base_url}{link}"
            file = s.get(link, headers={"Referer": detail_url}, timeout=self.timeout)
            self._check(file)
            ctype = file.headers.get("Content-Type", "application/octet-stream")
            if "text/html" in ctype:
                raise _LoggedOut
            if len(file.content) < 100:
                raise FdmError("FDM_EMPTY_FILE", "FDM returned an empty file")
            name = link.rsplit("/", 1)[-1].split("?", 1)[0]
            return DrawingFile(content=file.content, content_type=ctype, file_name=name)

        return self._with_session(run)  # type: ignore[no-any-return]


_client: FdmClient | None = None


def get_fdm_client() -> FdmClient:
    global _client
    if _client is None:
        _client = FdmClient()
    return _client
