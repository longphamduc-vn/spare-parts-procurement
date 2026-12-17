"""Login log: each sign-in, failed sign-in and sign-out (audit.read)."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, utcnow


class LoginEvent(Base):
    __tablename__ = "login_event"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True, nullable=False)
    #: login | failed | logout
    event: Mapped[str] = mapped_column(String(10), nullable=False)
    #: sso | windows
    method: Mapped[str] = mapped_column(String(10), nullable=False)
    #: Login name; empty on a failure before the user was known.
    sso_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False, default="")
    employee_number: Mapped[str] = mapped_column(String(50), nullable=False, default="")
    employee_name: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    #: Error code of a failure (e.g. WINDOWS_USER_NOT_IN_EMS).
    code: Mapped[str] = mapped_column(String(60), nullable=False, default="")
    client_ip: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    user_agent: Mapped[str] = mapped_column(String(300), nullable=False, default="")
