"""Login sessions of procurement-web users. Only a hash of the session token is stored."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin


class UserSession(TimestampMixin, Base):
    __tablename__ = "user_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    sso_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    user_id: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    employee_number: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    employee_name: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    department_code: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    department_name: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    organization_id: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    # "sso" ("dev" only on sessions opened before the dev login was removed)
    auth_method: Mapped[str] = mapped_column(String(10), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
