"""SSO cookies for the company LLM service, opened as ops-workflow opens FDM's.

The service answers HTTP 200 ``{"operation": "login"}`` to a request without its sign-in. With
``PROCUREMENT_API_LLM_SSO_LOGIN_URL`` set (a page of the service served on GET, where the SSO login
returns), procurement-api opens an SSO session through the SSO agent of the PC it runs on and sends
its cookies with every question; a session the service no longer accepts is opened again once.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from dataclasses import replace
from typing import Any

from ems_auth.config import EmsAuthConfig
from ems_auth.errors import LoginError
from ems_auth.sso import SsoClient

from procurement_api.errors import AppError

logger = logging.getLogger("procurement_api.llm_sso")

Cookies = dict[str, str]
#: Opens an SSO session on a page and gives its cookies (blocking: run in a thread).
Opener = Callable[[EmsAuthConfig, str], Cookies]

_cookies: dict[str, Cookies] = {}
_lock = asyncio.Lock()


def open_cookies(sso: EmsAuthConfig, login_url: str) -> Cookies:
    session = SsoClient(replace(sso, ssoid_source="")).open_session(login_url)
    return {c.name: c.value or "" for c in session.cookies}


#: Replaced in tests.
opener: Opener = open_cookies


async def cookies(sso: EmsAuthConfig, login_url: str, *, fresh: bool = False) -> Cookies:
    """The session's cookies, opened on first use or when ``fresh``."""
    async with _lock:
        if fresh or login_url not in _cookies:
            try:
                _cookies[login_url] = await asyncio.to_thread(opener, sso, login_url)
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
