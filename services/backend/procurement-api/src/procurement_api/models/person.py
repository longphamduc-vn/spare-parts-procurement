"""Everyone the app knows (design v7): people of the workflow, users who sign in, contacts of the
purchase side. One row per EMS employee number.

* ``org_code`` is the lowest organisation node the person belongs to (a team, part or unit); the
  team, department and budget follow from the tree.
* ``role`` is the app role (``role_level``); ``is_lead`` marks a lead of ``org_code`` (a flag, so an
  Admin or LEC may be a lead too). Super admins come from PROCUREMENT_API_SUPER_ADMINS.
* The processes a person works on are ``person_process``; at most one is the default (header).
* Tasks of the purchase side are ``person_duty`` (catalog: ``contact_function`` > ``contact_duty``);
  a person with at least one task is a contact.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, Numeric, String, text
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin, utcnow

# (code, name, rank): a higher rank holds every permission of the lower ones.
ROLE_LEVELS: tuple[tuple[str, str, int], ...] = (
    ("SUPER_ADMIN", "Super admin", 50),
    ("ADMIN", "Admin", 40),
    ("LEC", "LEC", 30),
    ("REQUESTOR", "Requestor", 20),
    ("VIEWER", "Viewer", 10),
)
SOURCES = ("MANUAL", "EMS", "IMPORT", "LOGIN")
# Purchase-side functions and their tasks (code, name, has its own mail template).
CONTACT_FUNCTIONS: tuple[tuple[str, str], ...] = (
    ("PURCHASER", "Purchaser"),
    ("COST", "Cost"),
    ("MASTER_CODE", "Master Code"),
)
CONTACT_DUTIES: tuple[tuple[str, str, str, bool], ...] = (
    ("ASSIGN", "PURCHASER", "Assign", True),
    ("QUOTE", "PURCHASER", "Quote", True),
    ("ACTIVE_PRICE", "PURCHASER", "Active price", True),
    ("APPRAISE", "COST", "Appraise", False),
    ("ACTIVE_CODE", "MASTER_CODE", "Active code", True),
)
DUTY_CODES = tuple(d[0] for d in CONTACT_DUTIES)


class RoleLevel(Base):
    __tablename__ = "role_level"

    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    rank: Mapped[int] = mapped_column(Integer, nullable=False, unique=True)


class Person(TimestampMixin, Base):
    __tablename__ = "person"

    # EMS employee number (e.g. VH900001), upper case.
    employee_no: Mapped[str] = mapped_column(String(50), primary_key=True)
    # EMS login name, lower case; empty: has not signed in.
    sso_id: Mapped[str | None] = mapped_column(String(100), unique=True, nullable=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    email: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    phone: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    # Job title from EMS (Technician, Engineer…), read only.
    job_title: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    org_code: Mapped[str | None] = mapped_column(ForeignKey("org.code"), nullable=True, index=True)
    # The EMS department the person is in; suggests ``org_code``.
    ems_dept_code: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    ems_user_id: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    ems_person_id: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    role: Mapped[str] = mapped_column(ForeignKey("role_level.code"), default="REQUESTOR", nullable=False, index=True)
    is_lead: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # A contact mailed at another address than ``email`` (a shared mailbox); empty: ``email``.
    contact_email: Mapped[str | None] = mapped_column(String(500), nullable=True)
    contact_cc: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    role_granted_by: Mapped[str | None] = mapped_column(String(100), nullable=True)
    role_granted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    approval_limit_usd: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    source: Mapped[str] = mapped_column(String(20), default="MANUAL", nullable=False)
    ems_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)


class PersonProcess(Base):
    """A process the person works on (inside their team's); ``is_default``: shown first in the header."""

    __tablename__ = "person_process"
    __table_args__ = (
        Index("uq_person_process_default", "employee_no", unique=True, sqlite_where=text("is_default")),
    )

    employee_no: Mapped[str] = mapped_column(ForeignKey("person.employee_no", ondelete="CASCADE"), primary_key=True)
    process_code: Mapped[str] = mapped_column(ForeignKey("process.code"), primary_key=True)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class PersonRoleLog(Base):
    """One change of a person's role or lead flag: who changed it, from what to what, when."""

    __tablename__ = "person_role_log"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    employee_no: Mapped[str] = mapped_column(String(50), index=True, nullable=False)
    # role | is_lead
    field: Mapped[str] = mapped_column(String(10), nullable=False)
    old_value: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    new_value: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    changed_by: Mapped[str] = mapped_column(String(100), nullable=False)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ContactFunction(Base):
    __tablename__ = "contact_function"

    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class ContactDuty(Base):
    __tablename__ = "contact_duty"

    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    function_code: Mapped[str] = mapped_column(ForeignKey("contact_function.code"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    has_mail: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class PersonDuty(Base):
    __tablename__ = "person_duty"

    employee_no: Mapped[str] = mapped_column(ForeignKey("person.employee_no", ondelete="CASCADE"), primary_key=True)
    duty_code: Mapped[str] = mapped_column(ForeignKey("contact_duty.code"), primary_key=True)

