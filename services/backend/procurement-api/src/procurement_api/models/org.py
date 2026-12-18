"""The organisation as one tree (Settings > Organisation): Plant > Department > Team > Part > Unit.

The code is the EMS department code (the EMS organizationId for a plant). ``ems_name`` keeps the
name EMS gave when the node came from EMS (a search, or the plant of a login); it is not typed. Rules a foreign key cannot hold (a parent one level up, a
budget on the node or an ancestor, a part's processes inside its team's) are in ``org_rules``.
"""

from __future__ import annotations

from sqlalchemy import Boolean, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin

PLANT, DEPARTMENT, TEAM, PART, UNIT = "PLANT", "DEPARTMENT", "TEAM", "PART", "UNIT"
# Top to bottom: a node's parent is the level just above it.
ORG_LEVELS = (PLANT, DEPARTMENT, TEAM, PART, UNIT)


class Org(TimestampMixin, Base):
    __tablename__ = "org"

    # EMS department code; a plant: the EMS organizationId (e.g. 20001); or a code typed in.
    code: Mapped[str] = mapped_column(String(50), primary_key=True)
    level: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    # None only for a plant.
    parent_code: Mapped[str | None] = mapped_column(ForeignKey("org.code"), nullable=True, index=True)
    # The EMS code when ``code`` is not one (a plant: the EMS organization code, e.g. A13).
    ems_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    # The name EMS gives (a plant: defaultOrgName of the login); "" when the node was typed in.
    ems_name: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    # The node whose budget it spends: itself or an ancestor; None = its parent's.
    budget_code: Mapped[str | None] = mapped_column(ForeignKey("org.code"), nullable=True, index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class OrgProcess(Base):
    """A process of a node. A team's rows give its processes and their order; a part's or a unit's
    are a subset of their team's, shown in the team's order (``sort_order`` None)."""

    __tablename__ = "org_process"
    __table_args__ = (UniqueConstraint("org_code", "sort_order", name="uq_org_process_org_code_sort_order"),)

    org_code: Mapped[str] = mapped_column(ForeignKey("org.code", ondelete="CASCADE"), primary_key=True)
    process_code: Mapped[str] = mapped_column(ForeignKey("process.code"), primary_key=True)
    sort_order: Mapped[int | None] = mapped_column(Integer, nullable=True)
