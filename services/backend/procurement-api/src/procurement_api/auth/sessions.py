"""App sessions: an opaque bearer token per login; the database keeps only its SHA-256."""

from __future__ import annotations

import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from ems_auth.ems import EmsUser
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.db import utcnow
from procurement_api.models import UserSession
from procurement_api.org_plant import register_plant

# last_seen_at is written at most this often, so session checks stay read-mostly.
_TOUCH_INTERVAL = timedelta(minutes=1)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def as_utc(value: datetime) -> datetime:
    """SQLite returns naive datetimes: treat them as UTC."""
    return value if value.tzinfo else value.replace(tzinfo=UTC)


async def create_session(
    db: AsyncSession, user: EmsUser, *, method: str, hours: int
) -> tuple[str, UserSession]:
    token = secrets.token_urlsafe(32)
    now = utcnow()
    row = UserSession(
        token_hash=hash_token(token),
        sso_id=user.sso_id,
        user_id=user.user_id,
        employee_number=user.employee_number,
        employee_name=user.employee_name,
        department_code=user.department_code,
        department_name=user.department_name,
        organization_id=user.organization_id,
        auth_method=method,
        expires_at=now + timedelta(hours=hours),
        last_seen_at=now,
    )
    db.add(row)
    await register_plant(db, user.organization_id, user.organization_code, user.organization_name,
                         user.employee_number)
    await db.commit()
    return token, row


async def find_active_session(db: AsyncSession, token: str) -> UserSession | None:
    """The live session of ``token`` (not expired, not revoked), or None."""
    row = (
        await db.execute(select(UserSession).where(UserSession.token_hash == hash_token(token)))
    ).scalar_one_or_none()
    now = utcnow()
    # A session without an employee number (opened before the login required one) signs in again.
    if row is None or row.revoked_at is not None or as_utc(row.expires_at) <= now or not row.employee_number:
        return None
    if now - as_utc(row.last_seen_at) >= _TOUCH_INTERVAL:
        row.last_seen_at = now
        await db.commit()
    return row


async def revoke_session(db: AsyncSession, row: UserSession) -> None:
    row.revoked_at = utcnow()
    await db.commit()
