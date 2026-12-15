"""EMS PO tracking (docs/plans/ems-po-tracking-plan.md): PO lines by WO number, issue transactions,
Admin corrections, the change log, and the month blocks and runs of the sync.

EMS columns that no rule reads stay in ``raw`` (the row as the month workflow gave it).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, Float, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin, utcnow


class EmsPoLine(TimestampMixin, Base):
    """One WO line of a PO request: a normal PO (with a PRV) or an emergency PO (often without)."""

    __tablename__ = "ems_po_line"

    wo_no: Mapped[str] = mapped_column(String(40), primary_key=True)
    is_emergency: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    #: Month block (``YYYY-MM``) of the request date the line was loaded with.
    block_month: Mapped[str] = mapped_column(String(7), index=True, nullable=False)
    prv_no: Mapped[str] = mapped_column(String(40), default="", index=True, nullable=False)
    po_request_no: Mapped[str] = mapped_column(String(40), default="", index=True, nullable=False)
    po_no: Mapped[str] = mapped_column(String(40), default="", index=True, nullable=False)
    item: Mapped[str] = mapped_column(String(40), default="", index=True, nullable=False)
    item_desc: Mapped[str] = mapped_column(Text, default="", nullable=False)
    request_qty: Mapped[float] = mapped_column(Float, default=0, nullable=False)
    po_qty: Mapped[float] = mapped_column(Float, default=0, nullable=False)
    receiving_qty: Mapped[float] = mapped_column(Float, default=0, nullable=False)
    issue_qty: Mapped[float | None] = mapped_column(Float, nullable=True)
    po_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    po_cancel: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    prv_status: Mapped[str] = mapped_column(String(80), default="", nullable=False)
    #: Dates as ``YYYY-MM-DD`` ("" when EMS has none).
    request_date: Mapped[str] = mapped_column(String(10), default="", nullable=False)
    po_date: Mapped[str] = mapped_column(String(10), default="", nullable=False)
    receiving_date: Mapped[str] = mapped_column(String(10), default="", nullable=False)
    delivery_confirm_date: Mapped[str] = mapped_column(String(10), default="", nullable=False)
    requestor_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    requestor_dept: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    budget_dept: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    budget_dept_code: Mapped[str] = mapped_column(String(40), default="", index=True, nullable=False)
    em_no: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    vendor_name: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    #: Status from the quantities (ems_po_rules.line_status) and whether the sync re-reads the line.
    status: Mapped[str] = mapped_column(String(30), default="", index=True, nullable=False)
    is_open: Mapped[bool] = mapped_column(Boolean, default=True, index=True, nullable=False)
    #: A rejected PRV the LEC set aside (created by mistake), with the note.
    ignored: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    ignore_note: Mapped[str] = mapped_column(String(500), default="", nullable=False)
    ignored_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    raw: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    synced_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class EmsIssue(Base):
    """One issue transaction; its unit price is the actual price of its PO (``po_no``)."""

    __tablename__ = "ems_issue"

    transaction_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    block_month: Mapped[str] = mapped_column(String(7), index=True, nullable=False)
    item: Mapped[str] = mapped_column(String(40), default="", index=True, nullable=False)
    issue_qty: Mapped[float] = mapped_column(Float, default=0, nullable=False)
    unit_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    issue_date: Mapped[str] = mapped_column(String(10), default="", nullable=False)
    po_no: Mapped[str] = mapped_column(String(40), default="", index=True, nullable=False)
    wo_no: Mapped[str] = mapped_column(String(40), default="", index=True, nullable=False)
    em_no: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    budget_dept_code: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    raw: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    synced_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class EmsPoCorrection(TimestampMixin, Base):
    """An Admin's value for one field of a line, with the EMS value it replaced."""

    __tablename__ = "ems_po_correction"
    __table_args__ = (UniqueConstraint("wo_no", "field"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    wo_no: Mapped[str] = mapped_column(String(40), index=True, nullable=False)
    field: Mapped[str] = mapped_column(String(40), nullable=False)
    value: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    ems_value: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class EmsPoChange(Base):
    """A field of a line that a sync found changed."""

    __tablename__ = "ems_po_change"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    wo_no: Mapped[str] = mapped_column(String(40), index=True, nullable=False)
    field: Mapped[str] = mapped_column(String(40), nullable=False)
    old: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    new: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True, nullable=False)


class EmsSyncBlock(Base):
    """The last load of one month of one source (``po``, ``emergency``, ``issue``)."""

    __tablename__ = "ems_sync_block"

    source: Mapped[str] = mapped_column(String(20), primary_key=True)
    month: Mapped[str] = mapped_column(String(7), primary_key=True)
    ok: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    rows: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error: Mapped[str] = mapped_column(String(500), default="", nullable=False)
    seconds: Mapped[float] = mapped_column(Float, default=0, nullable=False)
    loaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class EmsSyncRun(Base):
    """One run of the sync: scheduled, first load (backfill) or months chosen by hand."""

    __tablename__ = "ems_sync_run"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    trigger: Mapped[str] = mapped_column(String(20), nullable=False)
    started_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True, nullable=False)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    blocks_done: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    blocks_failed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    lines_new: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    lines_changed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    lines_closed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error: Mapped[str] = mapped_column(String(500), default="", nullable=False)
