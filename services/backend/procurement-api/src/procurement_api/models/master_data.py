"""Master data of Settings (design v7): processes, equipment (EM Nos) and the models made on
each line. The organisation (plant to unit) is ``models.org``. References are checked by
``procurement_api.master_data`` when a batch is saved.
"""

from __future__ import annotations

from sqlalchemy import Boolean, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin


class Process(TimestampMixin, Base):
    __tablename__ = "process"

    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    # No order of its own: a team orders its processes (``org_process.sort_order``).
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class Equipment(TimestampMixin, Base):
    """A machine (EM No), design v7. ``factory``, ``shop``, ``group_line`` and ``floor`` are read
    from the code when shown, not stored; ``line_id`` is read from the code on save and stored: the
    lines are the values of this column (there is no line table). Its budget is its team's."""

    __tablename__ = "equipment"

    em_no: Mapped[str] = mapped_column(String(50), primary_key=True)
    # "#" + floor + line number on two digits, e.g. "#201".
    line_id: Mapped[str | None] = mapped_column(String(50), nullable=True, index=True)
    # A TEAM node of ``org``.
    team_code: Mapped[str | None] = mapped_column(ForeignKey("org.code"), nullable=True, index=True)
    process_code: Mapped[str | None] = mapped_column(ForeignKey("process.code"), nullable=True, index=True)
    machine: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    # Unit of the machine (EBOM), not an organisation unit.
    unit: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    assembly: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    element: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    maker: Mapped[str] = mapped_column(String(200), default="", nullable=False)


class ProductionModel(TimestampMixin, Base):
    """A model (product) made on a line for a process; the line must be one of ``equipment.line_id``
    (checked on save, no foreign key)."""

    __tablename__ = "production_model"

    line_id: Mapped[str] = mapped_column(String(50), primary_key=True)
    process_code: Mapped[str] = mapped_column(ForeignKey("process.code"), primary_key=True)
    model_code: Mapped[str] = mapped_column(String(100), primary_key=True, index=True)
    # Has a production plan.
    is_planned: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Employee number of who saved it.
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)
