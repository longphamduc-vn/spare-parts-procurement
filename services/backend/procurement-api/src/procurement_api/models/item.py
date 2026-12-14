"""Item catalogue: the EMS item master of each Q-code procurement has met.

A Q-code is fetched from EMS (through ops-workflow) the first time it is looked up and is never
asked for again: EMS holds about 600 000 codes, the catalogue keeps only the ones in use. Only the
fields that do not change are kept here (Item, Item Desc, Catalog Group, Maker, Model); prices,
statuses and stock are read separately.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    Integer,
    String,
    Text,
    UniqueConstraint,
    false,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin


class Item(TimestampMixin, Base):
    __tablename__ = "item"

    item: Mapped[str] = mapped_column(String(50), primary_key=True)
    item_desc: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    catalog_group: Mapped[str] = mapped_column(String(200), default="", server_default="", nullable=False, index=True)
    category_code: Mapped[str] = mapped_column(String(50), default="", server_default="", nullable=False, index=True)
    maker: Mapped[str] = mapped_column(String(200), default="", server_default="", nullable=False)
    model: Mapped[str] = mapped_column(String(200), default="", server_default="", nullable=False)
    inventory_item_id: Mapped[str] = mapped_column(String(50), default="", server_default="", nullable=False)


class ItemCategory(TimestampMixin, Base):
    __tablename__ = "item_category"

    code: Mapped[str] = mapped_column(String(50), primary_key=True)
    description: Mapped[str] = mapped_column(String(200), default="", server_default="", nullable=False)
    catalog_group_id: Mapped[str] = mapped_column(String(50), default="", server_default="", nullable=False)
    unique_no: Mapped[str] = mapped_column(String(20), default="", server_default="", nullable=False)
    item_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    maybe_truncated: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)


class ItemStatus(TimestampMixin, Base):
    """Volatile EMS status, interlocks, and pricing details for one Q-code."""

    __tablename__ = "item_status"

    item: Mapped[str] = mapped_column(String(50), primary_key=True)
    # Interlock flags (purchasing.item_po_status.list)
    stop_po: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)
    disuse: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)
    aging: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)
    unit_price_status_code: Mapped[str] = mapped_column(String(30), default="", server_default="", nullable=False)
    unit_price_flag: Mapped[str] = mapped_column(String(10), default="", server_default="", nullable=False)
    transfer: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)
    transfer_qty: Mapped[float] = mapped_column(Float, default=0.0, server_default="0", nullable=False)
    wait_repair: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)
    wait_repair_qty: Mapped[float] = mapped_column(Float, default=0.0, server_default="0", nullable=False)
    po_opt_target: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)
    quality_mgt_target: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)
    item_status_code: Mapped[str] = mapped_column(String(50), default="", server_default="", nullable=False)
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Reference price & warehouse-wide stock (display only, never used for conclusions)
    ref_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    ref_price_repair: Mapped[float | None] = mapped_column(Float, nullable=True)
    ref_price_reuse: Mapped[float | None] = mapped_column(Float, nullable=True)
    red_flag: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)
    onhand_qty: Mapped[float | None] = mapped_column(Float, nullable=True)
    allocated_qty: Mapped[float | None] = mapped_column(Float, nullable=True)
    available_qty: Mapped[float | None] = mapped_column(Float, nullable=True)
    stock_transfer_qty: Mapped[float | None] = mapped_column(Float, nullable=True)
    stock_repair_request_qty: Mapped[float | None] = mapped_column(Float, nullable=True)
    stock_wait_repair_qty: Mapped[float | None] = mapped_column(Float, nullable=True)
    stock_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    uom: Mapped[str] = mapped_column(String(20), default="", server_default="", nullable=False)
    fdm_url: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    hold_reason: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)

    # item-detail detail fields (spare_parts.item_detail.retrieve)
    stop_po_detail: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)
    stop_po_reason: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    stop_po_desc: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    stop_po_requestor: Mapped[str] = mapped_column(String(100), default="", server_default="", nullable=False)
    stop_po_implemented_at: Mapped[str] = mapped_column(String(30), default="", server_default="", nullable=False)
    price_reg_status: Mapped[str] = mapped_column(String(120), default="", server_default="", nullable=False)
    unit_price_po: Mapped[float | None] = mapped_column(Float, nullable=True)
    unit_price_po_exact: Mapped[float | None] = mapped_column(Float, nullable=True)
    alternate_item: Mapped[str] = mapped_column(String(50), default="", server_default="", nullable=False)
    min_order_qty: Mapped[float | None] = mapped_column(Float, nullable=True)
    buy_item_type: Mapped[str] = mapped_column(String(100), default="", server_default="", nullable=False)
    vendor_name: Mapped[str] = mapped_column(String(200), default="", server_default="", nullable=False)
    request_qty: Mapped[float | None] = mapped_column(Float, nullable=True)
    po_standby_qty: Mapped[float | None] = mapped_column(Float, nullable=True)
    po_remained_qty: Mapped[float | None] = mapped_column(Float, nullable=True)
    detail_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # price-by-site site pricing & target-stock detail target/lead-time fields
    price_by_site: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    lowest_unit_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    lowest_unit_price_org: Mapped[str] = mapped_column(String(10), default="", server_default="", nullable=False)
    unit_price_gap_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    price_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    lead_time_days: Mapped[float | None] = mapped_column(Float, nullable=True)
    target_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Purchaser assignment (item-popup purchasing.item.popup_retrieve): buyer_id is the EMS personId of the buyer;
    # po_ownership empty = the company buys the code itself (SUPPLYONE etc. = an outside purchasing company).
    buyer_id: Mapped[str] = mapped_column(String(30), default="", server_default="", nullable=False)
    buyer_name: Mapped[str] = mapped_column(String(200), default="", server_default="", nullable=False)
    po_ownership: Mapped[str] = mapped_column(String(50), default="", server_default="", nullable=False)
    po_type_code: Mapped[str] = mapped_column(String(20), default="", server_default="", nullable=False)
    buyer_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    status_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    step_errors: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)


class ItemStatusHistory(Base):
    """Append-only change log for item_status fields; rows are written only when a value changes."""

    __tablename__ = "item_status_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    item: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    field: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    old_value: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    new_value: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    previous_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    source: Mapped[str] = mapped_column(String(20), default="manual", server_default="manual", nullable=False)


class ItemWatch(Base):
    """Q-codes registered for daily automatic price & interlock refresh."""

    __tablename__ = "item_watch"

    item: Mapped[str] = mapped_column(String(50), primary_key=True)
    registered_by: Mapped[str] = mapped_column(String(100), default="", server_default="", nullable=False)
    registered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true(), nullable=False, index=True)
    source: Mapped[str] = mapped_column(String(50), default="", server_default="", nullable=False)


class ItemTeamStock(Base):
    """Per-team onhand and issuing stock breakdown (manually/temporarily populated per Q-code)."""

    __tablename__ = "item_team_stock"
    __table_args__ = (UniqueConstraint("item", "department_code", "department_name", name="uq_item_team_stock_dept"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    item: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    department_code: Mapped[str] = mapped_column(String(50), default="", server_default="", nullable=False)
    department_name: Mapped[str] = mapped_column(String(150), default="", server_default="", nullable=False)
    onhand_qty: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    issuing_qty: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    note: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
