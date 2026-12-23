"""Replenishment data of procurement-web (docs/sso-simulation-and-api-data-plan.md, step 5).

* ``replenishment_doc``: the web's documents, one ``kind`` each: replenishment rules, substitute
  groups and purchase prep lines (the cart, one per user). Kept as sent (``data``) with the
  columns they are searched by and a ``version`` that a save must name.
* ``item_note``: per Q-code, the custom name and the lead time in days.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import JSON, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin

DOC_KINDS = ("rule", "substitute-group", "prep-line")


class ReplenishmentDoc(TimestampMixin, Base):
    __tablename__ = "replenishment_doc"

    kind: Mapped[str] = mapped_column(String(20), primary_key=True)
    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    team: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    item_code: Mapped[str] = mapped_column(String(50), default="", index=True, nullable=False)
    # Prep lines: the employee number of the user whose cart holds the line.
    owner_employee_no: Mapped[str] = mapped_column(String(100), default="", index=True, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    data: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    created_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class ItemNote(TimestampMixin, Base):
    __tablename__ = "item_note"

    code: Mapped[str] = mapped_column(String(50), primary_key=True)
    custom_name: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    #: 0 = not set.
    lead_time_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class CommonItem(TimestampMixin, Base):
    """An item used by several processes of a department: engineers of any process of the
    department may register and plan it (scope ``PROCESS``). The department's LEC marks it."""

    __tablename__ = "common_item"

    dept_code: Mapped[str] = mapped_column(String(50), primary_key=True)
    item_code: Mapped[str] = mapped_column(String(50), primary_key=True)
    marked_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)
