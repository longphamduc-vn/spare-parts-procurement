"""Purchase requisitions and their review history (docs/sso-simulation-and-api-data-plan.md, step 4).

A requisition is kept as the web's document (``data``, a ``RequisitionItem`` without its
``reviewHistory``) plus the columns it is searched by, copied from the document on every save.
The review history is its own table: events are only added, stamped with who and when by the API.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin, utcnow

REQUISITION_STATUSES = (
    "DRAFT", "SUBMITTED", "UNDER_REVIEW", "FEEDBACK_PENDING", "PENDING", "APPROVED",
    "REJECTED", "ORDERED", "FULFILLED", "WITHDRAWN", "QUOTED",
)
# PURCHASE: may be ordered. QUOTE_ONLY: only a price is wanted; it ends as QUOTED, never ordered
# (docs/plans/quote-only-requisition-plan.md).
REQUISITION_PURPOSES = ("PURCHASE", "QUOTE_ONLY")


class Requisition(TimestampMixin, Base):
    __tablename__ = "requisition"

    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    status: Mapped[str] = mapped_column(String(20), index=True, nullable=False)
    review_stage: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    purpose: Mapped[str] = mapped_column(String(20), default="PURCHASE", index=True, nullable=False,
                                         server_default="PURCHASE")
    team: Mapped[str] = mapped_column(String(50), default="", index=True, nullable=False)
    item_code: Mapped[str] = mapped_column(String(50), default="", index=True, nullable=False)
    batch_id: Mapped[str] = mapped_column(String(50), default="", index=True, nullable=False)
    # Who asked for it: employee number (as the web keys people) and ssoId of the creator.
    requestor_employee_id: Mapped[str] = mapped_column(String(50), default="", index=True, nullable=False)
    requestor_sso_id: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    # ``createdAt`` of the document (when the requestor registered it).
    requested_at: Mapped[str] = mapped_column(String(40), default="", index=True, nullable=False)
    #: +1 on every save; a save names the version it read, or is refused (someone else saved).
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    data: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    created_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class RequisitionEvent(Base):
    """One step of the review (a ``ReviewEvent`` of the web)."""

    __tablename__ = "requisition_event"

    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    requisition_id: Mapped[str] = mapped_column(
        String(50), ForeignKey("requisition.id", ondelete="CASCADE"), index=True, nullable=False)
    event_id: Mapped[str] = mapped_column(String(80), nullable=False)
    action: Mapped[str] = mapped_column(String(30), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    stage: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    # Who did it (from the session, never from the request) and when.
    by_sso_id: Mapped[str] = mapped_column(String(100), nullable=False)
    by_employee_id: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    by_name: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    # The other fields of the event (fields, quantity, reviewer, revision, outcome, onBehalfOf).
    data: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)


class RequisitionCounter(Base):
    """Last requisition number given in a year: the API numbers requisitions ``REQ-<year>-NNN``."""

    __tablename__ = "requisition_counter"

    year: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    last: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
