"""Roles of procurement-web users and who may grant them. The role is on the user's row of
``person`` (design v7): a signed-in user's by employee number, the same whichever way they logged in;
Users & roles names people by login name (``sso_id``). Super admins are login names.

* Super admins (PROCUREMENT_API_SUPER_ADMINS) are always ADMIN; their role cannot be changed here.
* Granting ADMIN, or changing the role of an ADMIN, needs a super admin.
* Any ADMIN may grant the other roles. A user without a granted role has the default role
  (VIEWER unless PROCUREMENT_API_DEFAULT_ROLE says otherwise), as has one whose role no longer
  exists.
* Each change of a role is written to ``person_role_log``.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime

from ems_auth.ems import EmsUser
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from procurement_api.db import utcnow
from procurement_api.errors import AppError, ConflictError, ForbiddenError, NotFoundError
from procurement_api.models import Person, PersonRoleLog, UserSession
from procurement_api.settings import ROLES, Settings

_LOGIN_NAME = re.compile(r"^[a-z0-9][a-z0-9._@-]{0,99}$")


def normalize(sso_id: str) -> str:
    return sso_id.strip().lower()


def is_super_admin(settings: Settings, sso_id: str) -> bool:
    return normalize(sso_id) in settings.super_admins


def _granted(row: Person | None) -> str | None:
    """The role someone granted (People or Users & roles); None: the default role applies."""
    return row.role if row and row.role_granted_at and row.role in ROLES else None


def effective_role(settings: Settings, sso_id: str, row: Person | None) -> str:
    if is_super_admin(settings, sso_id):
        return "ADMIN"
    return _granted(row) or settings.default_role


@dataclass(frozen=True)
class RoleInfo:
    sso_id: str
    role: str
    is_super_admin: bool
    #: True when the role was granted (not the default, not a super admin).
    granted: bool
    is_lead: bool = False
    employee_name: str = ""
    employee_number: str = ""
    department_name: str = ""
    role_granted_by: str | None = None
    role_granted_at: datetime | None = None
    last_login_at: datetime | None = None


def role_info(settings: Settings, sso_id: str, row: Person | None) -> RoleInfo:
    return RoleInfo(
        sso_id=normalize(sso_id),
        role=effective_role(settings, sso_id, row),
        is_super_admin=is_super_admin(settings, sso_id),
        granted=bool(_granted(row)) and not is_super_admin(settings, sso_id),
        is_lead=bool(row and row.is_lead),
        employee_name=row.name if row else "",
        employee_number=row.employee_no if row else "",
        department_name=row.ems_dept_code if row else "",
        role_granted_by=row.role_granted_by if row else None,
        role_granted_at=row.role_granted_at if row else None,
        last_login_at=row.last_login_at if row else None,
    )


async def _get(db: AsyncSession, sso_id: str) -> Person | None:
    key = normalize(sso_id)
    return (await db.scalars(select(Person).where(Person.sso_id == key))).first() if key else None


async def role_of(db: AsyncSession, settings: Settings, user: UserSession) -> RoleInfo:
    """The role of a signed-in user: their person by employee number (SSO and Windows may give
    different login names), super admin by login name."""
    return role_info(settings, user.sso_id, await db.get(Person, user.employee_number.strip().upper()))


def _login_name(sso_id: str) -> str | None:
    """A login name to keep; an encrypted ssoId (hex) is not one."""
    key = normalize(sso_id)
    if not _LOGIN_NAME.match(key) or re.fullmatch(r"[0-9a-f]{16,}", key):
        return None
    return key


async def record_login(db: AsyncSession, settings: Settings, user: EmsUser) -> None:
    """Keep the user's EMS profile on their person (added when missing, source LOGIN), so admins
    see who signed in. Without an employee number nothing is kept. Commits."""
    employee_no = user.employee_number.strip().upper()
    login = _login_name(user.sso_id)
    if not employee_no:
        return
    row = await db.get(Person, employee_no)
    if row is None:
        row = Person(employee_no=employee_no, name=user.employee_name or employee_no, role=settings.default_role,
                     source="LOGIN", ems_dept_code=user.department_code or "")
        db.add(row)
    if login and row.sso_id != login:
        # The login name moves to this person (EMS's login is authoritative).
        other = await _get(db, login)
        if other is not None and other is not row:
            other.sso_id = None
            await db.flush()
        row.sso_id = login
    row.name = user.employee_name or row.name
    row.ems_user_id = user.user_id or row.ems_user_id
    row.last_login_at = utcnow()
    await db.commit()


async def list_users(db: AsyncSession, settings: Settings) -> list[RoleInfo]:
    """Everyone with a login name or a granted role, plus super admins who never signed in."""
    rows = [r for r in await db.scalars(select(Person)) if r.sso_id or r.role_granted_at]
    known = {r.sso_id for r in rows if r.sso_id}
    infos = [role_info(settings, r.sso_id or "", r) for r in rows]
    infos += [
        role_info(settings, name, None) for name in settings.super_admins if name not in known
    ]
    order = {role: i for i, role in enumerate(ROLES)}
    return sorted(infos, key=lambda i: (not i.is_super_admin, order.get(i.role, 99), i.sso_id, i.employee_number))


async def _person_to_grant(db: AsyncSession, key: str) -> Person:
    row = await _get(db, key)
    if row is None:
        raise NotFoundError(f"{key} is not in People: add them (or let them sign in) first.", code="USER_NOT_FOUND")
    return row


@dataclass(frozen=True)
class RoleChange:
    """A change of a person's role or lead flag, as ``person_role_log`` keeps it."""

    field: str
    old: str
    new: str
    by: str


@dataclass(frozen=True)
class Granter:
    """Who changes a role: their login name (checked as ADMIN) and employee number (logged)."""

    login: str
    employee_no: str = ""

    @property
    def name(self) -> str:
        return self.employee_no or self.login


def log_role(db: AsyncSession, row: Person, change: RoleChange) -> None:
    if change.old != change.new:
        db.add(PersonRoleLog(employee_no=row.employee_no, field=change.field, old_value=change.old,
                             new_value=change.new, changed_by=change.by))


async def set_role(db: AsyncSession, settings: Settings, granter: Granter, sso_id: str, role: str | None) -> RoleInfo:
    """Grant ``role`` to ``sso_id`` (None: back to the default role). The granter must be ADMIN;
    a change of ADMIN needs a super admin."""
    actor = granter.login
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
    row = await _person_to_grant(db, key)
    current = effective_role(settings, key, row)
    if (role == "ADMIN" or current == "ADMIN") and not is_super_admin(settings, actor):
        raise ForbiddenError(
            "Only a super admin grants or removes the ADMIN role.", code="SUPER_ADMIN_REQUIRED"
        )
    new = role or settings.default_role
    log_role(db, row, RoleChange("role", current, new, granter.name))
    row.role = new
    row.role_granted_by = granter.name if role else None
    row.role_granted_at = utcnow() if role else None
    await db.commit()
    return role_info(settings, key, row)


async def role_history(db: AsyncSession, employee_no: str = "", limit: int = 200) -> list[PersonRoleLog]:
    """Latest changes of roles and lead flags first; of one person when ``employee_no`` is given."""
    query = select(PersonRoleLog).order_by(PersonRoleLog.id.desc()).limit(limit)
    if employee_no:
        query = query.where(PersonRoleLog.employee_no == employee_no.strip().upper())
    return list(await db.scalars(query))
