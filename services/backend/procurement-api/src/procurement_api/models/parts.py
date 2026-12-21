"""Parts data shared by every process (docs/plans/ebom-plan.md, section 4.2): user-defined part
groups, the part group and production models of a code, and substitute groups.

``item_part`` and ``item_model`` point to ``item`` (no code deletes item rows). Substitute members do
not: groups moved from the old JSON documents may hold codes never loaded into the catalogue.
"""

from __future__ import annotations

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Index, Integer, String, func, text
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin

DIRECTIONS = ("TWO_WAY", "ONE_WAY")


class PartGroup(TimestampMixin, Base):
    """What a code is, named by the users (Diaphragm Lower, Fiber Sensor), in a category."""

    __tablename__ = "part_group"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    #: What the group is a kind of (Diaphragm for Lower Diaphragm), set where the EMS catalog group
    #: is wrong or too wide; empty: the catalog group of its codes.
    category: Mapped[str] = mapped_column(String(100), default="", server_default="", nullable=False)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


# Names are unique whatever their case ("Cable" and "cable" are one group).
Index("uq_part_group_name", func.lower(PartGroup.name), unique=True)


class ItemPart(TimestampMixin, Base):
    """The part group of a code: at most one."""

    __tablename__ = "item_part"

    item: Mapped[str] = mapped_column(ForeignKey("item.item"), primary_key=True)
    part_group_id: Mapped[int] = mapped_column(ForeignKey("part_group.id"), index=True, nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class ItemModel(Base):
    """A production model the code is limited to; a code with none serves every model."""

    __tablename__ = "item_model"

    item: Mapped[str] = mapped_column(ForeignKey("item.item"), primary_key=True)
    # One of ``production_model.model_code`` when saved (no foreign key: that key has three columns).
    model_code: Mapped[str] = mapped_column(String(100), primary_key=True, index=True)


class SubstituteGroup(TimestampMixin, Base):
    """Interchangeable codes; ``direction`` serves the Suggestions screen, the EBOM ignores it."""

    __tablename__ = "substitute_group"
    __table_args__ = (CheckConstraint("direction IN ('TWO_WAY', 'ONE_WAY')", name="direction"),)

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    direction: Mapped[str] = mapped_column(String(10), nullable=False)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    # Raised by every save of the group or its codes; a save names the version it read.
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # Shown by the screens ("VH900038 (Ho Minh Chi 038)").
    created_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class SubstituteMember(Base):
    """A code of a substitute group: a code is in at most one group, one code per group is primary."""

    __tablename__ = "substitute_member"
    __table_args__ = (
        Index("uq_substitute_member_primary", "group_id", unique=True,
              sqlite_where=text("is_primary"), postgresql_where=text("is_primary")),
    )

    item: Mapped[str] = mapped_column(String(50), primary_key=True)
    group_id: Mapped[str] = mapped_column(ForeignKey("substitute_group.id", ondelete="CASCADE"), index=True,
                                          nullable=False)
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
