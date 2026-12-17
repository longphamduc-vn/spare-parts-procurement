"""Login log: one row per sign-in, failed sign-in and sign-out, kept PROCUREMENT_API_LOGIN_LOG_DAYS."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import timedelta

from ems_auth.ems import EmsUser
from fastapi import Request
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.db import utcnow
from procurement_api.models import LoginEvent, UserSession

log = logging.getLogger("procurement_api.login")

EVENTS = ("login", "failed", "logout")
#: Proxies whose X-Forwarded-For is believed: the web's own proxy on this machine.
TRUSTED_PROXIES = frozenset({"127.0.0.1", "::1"})
USER_AGENT_MAX = 300


def client_ip(request: Request) -> str:
    """The browser's address; behind the local /papi proxy, the first X-Forwarded-For entry."""
    direct = request.client.host if request.client else ""
    forwarded = request.headers.get("x-forwarded-for", "")
    if direct in TRUSTED_PROXIES and forwarded:
        return forwarded.split(",")[0].strip()[:64]
    return direct[:64]


@dataclass(frozen=True)
class Entry:
    """One event: ``event`` in EVENTS, ``method`` sso or windows, ``code`` the error of a failure."""

    event: str
    method: str
    sso_id: str = ""
    employee_number: str = ""
    employee_name: str = ""
    code: str = ""

    @classmethod
    def of(cls, event: str, method: str, user: EmsUser | UserSession) -> Entry:
        return cls(event, method, user.sso_id, user.employee_number, user.employee_name)


async def record(db: AsyncSession, request: Request, entry: Entry) -> None:
    """Keep one event and drop the ones past the kept days. Commits."""
    keep_days: int = request.app.state.settings.login_log_days
    ip = client_ip(request)
    db.add(LoginEvent(
        event=entry.event, method=entry.method, sso_id=entry.sso_id.lower(),
        employee_number=entry.employee_number, employee_name=entry.employee_name, code=entry.code,
        client_ip=ip, user_agent=request.headers.get("user-agent", "")[:USER_AGENT_MAX],
    ))
    await db.execute(delete(LoginEvent).where(LoginEvent.at < utcnow() - timedelta(days=keep_days)))
    await db.commit()
    log.info("%s %s %s %s from %s", entry.event, entry.method, entry.sso_id or "-", entry.code, ip)


async def history(
    db: AsyncSession, sso_id: str = "", event: str = "", limit: int = 200
) -> list[LoginEvent]:
    """Latest events first, of one user and/or one kind when given."""
    query = select(LoginEvent).order_by(LoginEvent.id.desc()).limit(limit)
    if sso_id:
        query = query.where(LoginEvent.sso_id == sso_id.strip().lower())
    if event:
        query = query.where(LoginEvent.event == event)
    return list(await db.scalars(query))
