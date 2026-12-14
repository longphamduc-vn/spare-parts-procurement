"""Users of procurement-web and the role granted to them.

A row is written at each login (profile from EMS) or when an admin grants a role to someone
who has not logged in yet. ``role`` NULL means the default role (PROCUREMENT_API_DEFAULT_ROLE).
Super admins (PROCUREMENT_API_SUPER_ADMINS) are ADMIN whatever this table says.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin, utcnow


class AppUser(TimestampMixin, Base):
    __tablename__ = "app_users"

    # Login name from EMS (ds_UserInfo.ssoId), lower case.
    sso_id: Mapped[str] = mapped_column(String(100), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    employee_number: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    employee_name: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    department_name: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    role: Mapped[str | None] = mapped_column(String(20), nullable=True)
    role_granted_by: Mapped[str | None] = mapped_column(String(100), nullable=True)
    role_granted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class RoleChange(Base):
    """One change of a user's role: who changed it, from what to what, when (audit.read)."""

    __tablename__ = "role_change"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    sso_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    old_role: Mapped[str] = mapped_column(String(20), nullable=False)
    new_role: Mapped[str] = mapped_column(String(20), nullable=False)
    changed_by: Mapped[str] = mapped_column(String(100), nullable=False)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
