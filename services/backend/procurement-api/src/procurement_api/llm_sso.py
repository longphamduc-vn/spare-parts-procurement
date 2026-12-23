"""SSO cookies for the company LLM service, opened as ops-workflow opens FDM's.

The service answers HTTP 200 ``{"operation": "login"}`` to a request without its sign-in. With
``PROCUREMENT_API_LLM_SSO_LOGIN_URL`` set (a page of the service served on GET, where the SSO login
returns), procurement-api opens an SSO session through the SSO agent of the PC it runs on and sends
its cookies with every question; a session the service no longer accepts is opened again once.
With ``PROCUREMENT_API_LLM_SSO_CHECK_URL`` set (the page the service's web asks first for the signed-in
user), the new session asks it too, as the browser does, and its status and JSON keys are logged.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from dataclasses import replace
from typing import Any

import requests
from ems_auth.config import EmsAuthConfig
from ems_auth.errors import LoginError
from ems_auth.sso import SsoClient

from procurement_api.errors import AppError

logger = logging.getLogger("procurement_api.llm_sso")

Cookies = dict[str, str]
#: Opens an SSO session on a login page, asks the check page if any, and gives its cookies
#: (blocking: run in a thread).
Opener = Callable[[EmsAuthConfig, str, str], Cookies]

_cookies: dict[str, Cookies] = {}
_lock = asyncio.Lock()


def check_session(session: requests.Session, check_url: str, timeout: float) -> None:
    """Ask the check page as the service's web does; log its status and JSON keys, never values."""
    try:
        resp = session.get(check_url, headers={"Accept": "application/json"}, timeout=timeout)
    except requests.RequestException as exc:
        logger.warning("LLM SSO check failed: %s", type(exc).__name__)
        return
    try:
        body = resp.json()
    except ValueError:
        body = None
    shape = sorted(body)[:20] if isinstance(body, dict) else resp.headers.get("content-type", "-")
    logger.info("LLM SSO check: HTTP %s, %s, asks to log in: %s", resp.status_code, shape, wants_login(body))


def open_cookies(sso: EmsAuthConfig, login_url: str, check_url: str) -> Cookies:
    session = SsoClient(replace(sso, ssoid_source="")).open_session(login_url)
    if check_url:
        check_session(session, check_url, sso.timeout_seconds)
    return {c.name: c.value or "" for c in session.cookies}


#: Replaced in tests.
opener: Opener = open_cookies


async def cookies(sso: EmsAuthConfig, login_url: str, *, check_url: str = "", fresh: bool = False) -> Cookies:
    """The session's cookies, opened on first use or when ``fresh``."""
    async with _lock:
        if fresh or login_url not in _cookies:
            try:
                _cookies[login_url] = await asyncio.to_thread(opener, sso, login_url, check_url)
                # Names only, never values: they show whether the service's session cookie came back.
                logger.info("LLM SSO session opened, cookies: %s", sorted(_cookies[login_url]))
            except LoginError as exc:
                logger.warning("LLM SSO login failed at %s: %s %s", exc.step, exc.code, exc.detail)
                raise AppError(f"SSO login to the LLM service failed: {exc.detail}",
                               code="LLM_SSO_FAILED", status_code=502) from exc
        return _cookies[login_url]


def forget() -> None:
    """Drop every session (tests)."""
    _cookies.clear()


def wants_login(body: Any) -> bool:
    return isinstance(body, dict) and body.get("operation") == "login"
