"""Roles of procurement-web users and who may grant them.

* Super admins (PROCUREMENT_API_SUPER_ADMINS) are always ADMIN; their role cannot be changed here.
* Granting ADMIN, or changing the role of an ADMIN, needs a super admin.
* Any ADMIN may grant the other roles. A user without a granted role has the default role
  (VIEWER unless PROCUREMENT_API_DEFAULT_ROLE says otherwise), as has one whose granted role no
  longer exists (BUYER, removed).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime

from ems_auth.ems import EmsUser
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.db import utcnow
from procurement_api.errors import AppError, ConflictError, ForbiddenError
from procurement_api.models import AppUser, RoleChange
from procurement_api.settings import ROLES, Settings

_LOGIN_NAME = re.compile(r"^[a-z0-9][a-z0-9._@-]{0,99}$")


def normalize(sso_id: str) -> str:
    return sso_id.strip().lower()


def is_super_admin(settings: Settings, sso_id: str) -> bool:
    return normalize(sso_id) in settings.super_admins


def effective_role(settings: Settings, sso_id: str, row: AppUser | None) -> str:
    if is_super_admin(settings, sso_id):
        return "ADMIN"
    granted = row.role if row and row.role in ROLES else None
    return granted or settings.default_role


@dataclass(frozen=True)
class RoleInfo:
    sso_id: str
    role: str
    is_super_admin: bool
    #: True when the role was granted (not the default, not a super admin).
    granted: bool
    employee_name: str = ""
    employee_number: str = ""
    department_name: str = ""
    role_granted_by: str | None = None
    role_granted_at: datetime | None = None
    last_login_at: datetime | None = None


def role_info(settings: Settings, sso_id: str, row: AppUser | None) -> RoleInfo:
    return RoleInfo(
        sso_id=normalize(sso_id),
        role=effective_role(settings, sso_id, row),
        is_super_admin=is_super_admin(settings, sso_id),
        granted=bool(row and row.role in ROLES) and not is_super_admin(settings, sso_id),
        employee_name=row.employee_name if row else "",
        employee_number=row.employee_number if row else "",
        department_name=row.department_name if row else "",
        role_granted_by=row.role_granted_by if row else None,
        role_granted_at=row.role_granted_at if row else None,
        last_login_at=row.last_login_at if row else None,
    )


async def _get(db: AsyncSession, sso_id: str) -> AppUser | None:
    return await db.get(AppUser, normalize(sso_id))


async def role_of(db: AsyncSession, settings: Settings, sso_id: str) -> RoleInfo:
    return role_info(settings, sso_id, await _get(db, sso_id))


async def record_login(db: AsyncSession, user: EmsUser) -> None:
    """Keep the user's EMS profile, so admins see who logged in. Commits."""
    key = normalize(user.sso_id)
    row = await _get(db, key)
    if row is None:
        row = AppUser(sso_id=key)
        db.add(row)
    row.user_id = user.user_id
    row.employee_number = user.employee_number
    row.employee_name = user.employee_name
    row.department_name = user.department_name
    row.last_login_at = utcnow()
    await db.commit()


async def list_users(db: AsyncSession, settings: Settings) -> list[RoleInfo]:
    """Everyone known (logged in or granted a role), plus super admins who never logged in."""
    rows = list((await db.execute(select(AppUser))).scalars())
    known = {r.sso_id for r in rows}
    infos = [role_info(settings, r.sso_id, r) for r in rows]
    infos += [
        role_info(settings, name, None) for name in settings.super_admins if name not in known
    ]
    order = {role: i for i, role in enumerate(ROLES)}
    return sorted(infos, key=lambda i: (not i.is_super_admin, order.get(i.role, 99), i.sso_id))


async def set_role(
    db: AsyncSession, settings: Settings, actor: str, sso_id: str, role: str | None
) -> RoleInfo:
    """Grant ``role`` to ``sso_id`` (None: back to the default role). ``actor`` must be ADMIN."""
    key = normalize(sso_id)
    if not _LOGIN_NAME.match(key):
        raise AppError(
            "Login name: letters, digits and . _ @ - (as in EMS, e.g. nguyenvana01).",
            code="SSOID_INVALID", status_code=422,
        )
    if role is not None:
        role = role.strip().upper()
        if role not in ROLES:
            raise AppError(f"Role must be one of {', '.join(ROLES)}.", code="ROLE_INVALID",
                           status_code=422)
    if is_super_admin(settings, key):
        raise ConflictError(
            f"{key} is a super admin (PROCUREMENT_API_SUPER_ADMINS): always ADMIN.",
            code="ROLE_LOCKED",
        )
    row = await _get(db, key)
    current = effective_role(settings, key, row)
    if (role == "ADMIN" or current == "ADMIN") and not is_super_admin(settings, actor):
        raise ForbiddenError(
            "Only a super admin grants or removes the ADMIN role.", code="SUPER_ADMIN_REQUIRED"
        )
    if row is None:
        row = AppUser(sso_id=key, user_id="", employee_number="", employee_name="",
                      department_name="")
        db.add(row)
    new = role or settings.default_role
    if new != current:
        db.add(RoleChange(sso_id=key, old_role=current, new_role=new, changed_by=normalize(actor)))
    row.role = role
    row.role_granted_by = normalize(actor) if role else None
    row.role_granted_at = utcnow() if role else None
    await db.commit()
    return role_info(settings, key, row)


async def role_history(db: AsyncSession, sso_id: str = "", limit: int = 200) -> list[RoleChange]:
    """Latest role changes first; of one user when ``sso_id`` is given."""
    query = select(RoleChange).order_by(RoleChange.id.desc()).limit(limit)
    if sso_id:
        query = query.where(RoleChange.sso_id == normalize(sso_id))
    return list(await db.scalars(query))
