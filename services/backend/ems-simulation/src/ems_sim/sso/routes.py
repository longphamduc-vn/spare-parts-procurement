"""HTTP side of the simulated SSO: token exchange, the EMS start page, and who is logged in.

* ``GET /sso/exchange?url=&token=`` - token -> session cookie, then back to ``url``.
* ``GET /ems/start`` - with the cookie: the page that hands ``gv_SsoId`` to the app;
  without it: the SSO login page (``sso-login.form``), as WebSEAL answers.
* ``/admin/sso`` - who is logged in to SSO on the simulated PC; log in as a seed user or log out.
"""

from __future__ import annotations

from html import escape
from typing import Any
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel
from sqlalchemy import select

from ems_sim.models.entities import User
from ems_sim.sso.state import SESSION_COOKIE, encode_sso_id, sso_state

sso_router = APIRouter(tags=["Simulated SSO"])

LOGIN_PAGE = (
    "<!DOCTYPE html><html><head><title>SSO login (simulated)</title></head><body>"
    '<form method="post" action="/sso-login.form">'
    "<p>Simulated SSO: nobody is logged in on this PC. Choose a user at /admin/sso/ui.</p>"
    "</form></body></html>"
)


def _login_page(status_code: int = 200) -> HTMLResponse:
    return HTMLResponse(LOGIN_PAGE, status_code=status_code)


def _safe_target(url: str) -> str:
    """Redirect only to a path of this server (never to another host)."""
    parts = urlsplit(url)
    path = parts.path or "/ems/start"
    return path + (f"?{parts.query}" if parts.query else "")


@sso_router.get("/sso/exchange", include_in_schema=False)
async def exchange_token(url: str = "", token: str = "") -> Any:
    session_id = sso_state.exchange(token)
    if session_id is None:
        return _login_page(401)
    resp = RedirectResponse(_safe_target(url), status_code=302)
    resp.set_cookie(SESSION_COOKIE, session_id, path="/", httponly=True)
    return resp


@sso_router.get("/ems/start", include_in_schema=False)
async def ems_start_page(request: Request) -> HTMLResponse:
    user = sso_state.user_of(request.cookies.get(SESSION_COOKIE))
    if user is None:
        return _login_page()
    sso_id = encode_sso_id(user)
    return HTMLResponse(
        "<!DOCTYPE html><html><head><title>EMS</title><script>"
        f'application.addVariable("gv_SsoId", "{sso_id}");'
        "</script></head><body>EMS (simulated)</body></html>"
    )


class SsoLoginIn(BaseModel):
    username: str


async def _users(request: Request) -> list[dict[str, str]]:
    async with request.app.state.session_factory() as session:
        rows = (await session.execute(select(User).order_by(User.id))).scalars().all()
    return [{"username": u.username, "name": u.name} for u in rows]


@sso_router.get("/admin/sso", tags=["Management"])
async def get_sso(request: Request) -> dict[str, Any]:
    return {"user": sso_state.user, "sessions": len(sso_state.sessions), "users": await _users(request)}


@sso_router.post("/admin/sso/login", tags=["Management"])
async def sso_login(body: SsoLoginIn, request: Request) -> dict[str, Any]:
    names = {u["username"].lower(): u["username"] for u in await _users(request)}
    username = names.get(body.username.strip().lower())
    if username is None:
        raise HTTPException(status_code=404, detail=f"No simulator user '{body.username}'")
    if sso_state.user != username:
        sso_state.logout()  # another person on the PC: the old sessions end
    sso_state.login(username)
    return await get_sso(request)


@sso_router.post("/admin/sso/logout", tags=["Management"])
async def sso_logout(request: Request) -> dict[str, Any]:
    sso_state.logout()
    return await get_sso(request)


@sso_router.get("/admin/sso/ui", include_in_schema=False)
async def sso_ui(request: Request) -> HTMLResponse:
    """A small page to choose who is logged in to the simulated SSO."""
    current = sso_state.user
    rows = "".join(
        f'<li><button onclick="go(\'login\', \'{escape(u["username"])}\')">'
        f'{escape(u["username"])}</button> {escape(u["name"])}'
        f'{" <b>(logged in)</b>" if u["username"] == current else ""}</li>'
        for u in await _users(request)
    )
    return HTMLResponse(
        "<!DOCTYPE html><html><head><title>Simulated SSO</title></head><body style='font-family:sans-serif'>"
        "<h2>Simulated SSO</h2>"
        f"<p>Logged in: <b>{escape(current) if current else 'nobody'}</b> "
        "<button onclick=\"go('logout')\">Log out</button></p>"
        f"<ul>{rows}</ul>"
        "<p>After a change, sign out of procurement-web and sign in again.</p>"
        "<script>async function go(a,u){await fetch('/admin/sso/'+a,{method:'POST',"
        "headers:{'Content-Type':'application/json'},body:JSON.stringify({username:u||''})});"
        "location.reload();}</script></body></html>"
    )
