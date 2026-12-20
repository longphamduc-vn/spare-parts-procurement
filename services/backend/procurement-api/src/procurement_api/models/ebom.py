"""EBOM registration (docs/plans/ebom-plan.md, sections 4.3 and 4.4): the codes of a process, the
codes on each target (machine, unit or assembly: the first 10, 12 or 14 characters of an EM No),
the required types of a process, and the history of every save.

Targets have no table: they are read from ``equipment``; the server checks them on save.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin, utcnow

REASONS = ("INITIAL", "IMPROVEMENT", "MODEL_CHANGE", "REPLACEMENT", "CORRECTION", "REMOVED")
TARGET_LENGTH_CHECK = "length(target_code) IN (10, 12, 14)"


class EbomProcessItem(TimestampMixin, Base):
    """A code used in the process, not placed on a target yet (no quantity)."""

    __tablename__ = "ebom_process_item"

    process_code: Mapped[str] = mapped_column(ForeignKey("process.code"), primary_key=True)
    item: Mapped[str] = mapped_column(ForeignKey("item.item"), primary_key=True, index=True)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class EbomRow(TimestampMixin, Base):
    """A code on a target. The other codes of its substitute group share the row and its quantity."""

    __tablename__ = "ebom_row"
    __table_args__ = (
        UniqueConstraint("process_code", "target_code", "item", name="uq_ebom_row_key"),
        CheckConstraint(TARGET_LENGTH_CHECK, name="target_length"),
        CheckConstraint("qty > 0", name="qty_positive"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    process_code: Mapped[str] = mapped_column(ForeignKey("process.code"), nullable=False)
    target_code: Mapped[str] = mapped_column(String(14), nullable=False)
    item: Mapped[str] = mapped_column(ForeignKey("item.item"), index=True, nullable=False)
    qty: Mapped[int] = mapped_column(Integer, nullable=False)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class EbomReqType(TimestampMixin, Base):
    """A required type of a process ("minimum to run the line"): categories and/or part groups."""

    __tablename__ = "ebom_req_type"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    process_code: Mapped[str] = mapped_column(ForeignKey("process.code"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


Index("uq_ebom_req_type_name", EbomReqType.process_code, func.lower(EbomReqType.name), unique=True)


class EbomReqCategory(Base):
    """A Q4 category of a required type, by ``item_category.catalog_group_id`` (its name may change)."""

    __tablename__ = "ebom_req_category"

    req_type_id: Mapped[int] = mapped_column(ForeignKey("ebom_req_type.id", ondelete="CASCADE"), primary_key=True)
    catalog_group_id: Mapped[str] = mapped_column(String(50), primary_key=True)


class EbomReqPartGroup(Base):
    __tablename__ = "ebom_req_part_group"

    req_type_id: Mapped[int] = mapped_column(ForeignKey("ebom_req_type.id", ondelete="CASCADE"), primary_key=True)
    part_group_id: Mapped[int] = mapped_column(ForeignKey("part_group.id"), primary_key=True, index=True)


class EbomReqTarget(Base):
    """A target the required type is attached to."""

    __tablename__ = "ebom_req_target"
    __table_args__ = (CheckConstraint(TARGET_LENGTH_CHECK, name="target_length"),)

    req_type_id: Mapped[int] = mapped_column(ForeignKey("ebom_req_type.id", ondelete="CASCADE"), primary_key=True)
    target_code: Mapped[str] = mapped_column(String(14), primary_key=True)


class EbomSave(Base):
    """One save: who, when, why. Its changes are ``ebom_change`` rows."""

    __tablename__ = "ebom_save"
    __table_args__ = (
        CheckConstraint("reason IN ('" + "', '".join(REASONS) + "')", name="reason"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    changed_by: Mapped[str] = mapped_column(String(100), nullable=False)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True, nullable=False)
    reason: Mapped[str] = mapped_column(String(20), nullable=False)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    # The save this one undid; a save is undone once at most.
    undo_of: Mapped[str | None] = mapped_column(ForeignKey("ebom_save.id"), unique=True, nullable=True)


class EbomChange(Base):
    """One change of a save. Rows are only inserted."""

    __tablename__ = "ebom_change"
    __table_args__ = (Index("ix_ebom_change_process_target", "process_code", "target_code"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    save_id: Mapped[str] = mapped_column(ForeignKey("ebom_save.id"), index=True, nullable=False)
    # '' for the shared parts data; per change, because one save may touch several processes.
    process_code: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    entity: Mapped[str] = mapped_column(String(30), nullable=False)
    # Natural key of the row, e.g. "PA|FABMTL21100101|QC-3104".
    entity_key: Mapped[str] = mapped_column(String(200), nullable=False)
    target_code: Mapped[str] = mapped_column(String(14), default="", nullable=False)
    item: Mapped[str] = mapped_column(String(50), default="", index=True, nullable=False)
    # None: the row did not exist before (added) / does not exist after (deleted).
    old_value: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    new_value: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
