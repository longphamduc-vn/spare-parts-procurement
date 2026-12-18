"""People of the procurement workflow (Settings > People): engineers, LEC reviewers, leaders.

Loaded from the EMS employee directory or entered by hand. EMS fields (name, e-mail, phone,
title, department, EMS ids) are refreshed from EMS; the workflow fields (role, processes, team,
notes, active) are kept here. ``sso_id`` links a person to their login and app role
(``app_users``).
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, String
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin

# TECHNICIAN sees the whole part and only reads: their app role stays VIEWER.
PERSONNEL_ROLES = ("ENGINEER", "LEC", "LEADER", "TECHNICIAN")
SOURCES = ("MANUAL", "EMS", "IMPORT")


class Personnel(TimestampMixin, Base):
    __tablename__ = "personnel"

    # EMS employee number (e.g. VH900001), upper case.
    employee_no: Mapped[str] = mapped_column(String(50), primary_key=True)
    # Login name (EMS ssoId, lower case); from the e-mail when loaded from EMS.
    sso_id: Mapped[str | None] = mapped_column(String(100), index=True, nullable=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    email: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    phone: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    title: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    department: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    department_code: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    ems_user_id: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    ems_person_id: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    role: Mapped[str] = mapped_column(String(20), default="ENGINEER", nullable=False)
    # The process the person works on now (positions.py); "" or one of ``processes``.
    process: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    # The processes of the person; an Engineer's are a subset of their part's. Empty: no process.
    processes: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False,
                                                 server_default="[]")
    # TEAM node (``Org.code``) the person works in; "" = not placed yet.
    team: Mapped[str] = mapped_column(String(200), default="", index=True, nullable=False)
    # PART node (``Org.code``) of the person inside the team; "" = the whole team (a team Lead).
    part: Mapped[str] = mapped_column(String(50), default="", nullable=False, server_default="")
    notes: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    source: Mapped[str] = mapped_column(String(20), default="MANUAL", nullable=False)
    ems_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
