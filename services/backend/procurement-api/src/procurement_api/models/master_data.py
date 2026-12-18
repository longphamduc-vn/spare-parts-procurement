"""Master data of Settings (docs/data-grid-plan.md, section 5): processes, lines, EM Nos.

The organisation (plant to unit) is ``models.org``. Lists of codes (the processes of a line) are
JSON arrays; references are checked by ``procurement_api.master_data`` when a batch is saved.
"""

from __future__ import annotations

from sqlalchemy import JSON, Boolean, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin


class Process(TimestampMixin, Base):
    __tablename__ = "process"

    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class Line(TimestampMixin, Base):
    __tablename__ = "line"

    # "#" + floor + line number on two digits, e.g. "#201" (as derived from an EM No).
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    factory_id: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    floor: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    processes: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    # Models (products) made on the line: a line makes several, an EM No has none of its own.
    models: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False, server_default="[]")
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class EmNo(TimestampMixin, Base):
    """A machine (EM No). ``factory``, ``shop``, ``group_line``, ``floor`` and ``line`` are derived from the code (``em_no_code.py``)."""

    __tablename__ = "em_no"

    em_no: Mapped[str] = mapped_column(String(50), primary_key=True)
    factory: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    group_line: Mapped[str] = mapped_column(String(20), default="", nullable=False, server_default="")
    floor: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    # A Line.id, e.g. "#201".
    line: Mapped[str] = mapped_column(String(50), default="", nullable=False, index=True)
    # Character 3 of the code, derived like factory to line.
    shop: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    process: Mapped[str] = mapped_column(String(20), default="", nullable=False, index=True)
    machine: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    unit: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    assembly: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    element: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    maker: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    # The team (``Org.code`` of a TEAM node) the machine belongs to; its budget is the default of the EM No's.
    team: Mapped[str] = mapped_column(String(50), default="", nullable=False, server_default="", index=True)
    budget_code: Mapped[str] = mapped_column(String(50), default="", nullable=False, server_default="")
    budget_name: Mapped[str] = mapped_column(String(300), default="", nullable=False, server_default="")
