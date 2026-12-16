"""Master Code and Purchaser contacts: the people LEC mails (activate a Stop PO code, quote a price)."""

from __future__ import annotations

from sqlalchemy import JSON, Boolean, String
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin


class Contact(TimestampMixin, Base):
    """One person in one role; the same person may hold both roles. Picked from the EMS directory."""

    __tablename__ = "contact"

    # MASTER_CODE or PURCHASER.
    role: Mapped[str] = mapped_column(String(20), primary_key=True)
    # EMS employee number, upper case.
    employee_no: Mapped[str] = mapped_column(String(50), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    # One or more addresses separated by ";"; all inside the company (MAIL_ALLOWED_DOMAINS).
    email: Mapped[str] = mapped_column(String(500), nullable=False)
    cc: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    # Catalog groups the person handles; empty: every group.
    scope: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # EMS personId: EMS names the buyer of a code by it (names repeat).
    ems_person_id: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    # Purchaser responsible for quotation (required for EMS buyer to count as assigned).
    handles_quote: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)
