"""Master data of Settings (docs/data-grid-plan.md, section 5): processes, parts, lines, teams, EM Nos.

Shared by every browser (they used to live in localStorage). Lists of codes (the processes of a
line or a unit, the processes and lines of a team) are JSON arrays; references are checked by
``procurement_api.master_data`` when a batch is saved.
"""

from __future__ import annotations

from sqlalchemy import JSON, Boolean, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin

# TECH: has teams, parts, processes and its own LEC. SUPPORT: Purchase, Cost, ... (no login yet).
DEPARTMENT_KINDS = ("TECH", "SUPPORT")


class BudgetMixin:
    """Budget Team of a team, part or unit (docs/plans/org-structure-plan.md): it starts as the EMS
    budget department and an ADMIN may change it; ``ems_budget_code`` is the value last read from
    EMS, so a difference can be shown as a warning."""

    budget_code: Mapped[str] = mapped_column(String(50), default="", nullable=False, server_default="")
    budget_name: Mapped[str] = mapped_column(String(300), default="", nullable=False, server_default="")
    ems_budget_code: Mapped[str] = mapped_column(String(50), default="", nullable=False,
                                                 server_default="")


class Department(TimestampMixin, Base):
    """A department of the company (docs/plans/permissions-plan.md): Tech Team 1, Tech Team 2,
    Purchase Team, ... An LEC handles one department; departments do not see each other's data."""

    __tablename__ = "department"

    code: Mapped[str] = mapped_column(String(50), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), default="TECH", nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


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


class Part(BudgetMixin, TimestampMixin, Base):
    """A part of a team (as in EMS: Team > Part > Unit). Loaded from the EMS department list or
    typed in; ``name`` is the short name used in the app."""

    __tablename__ = "part"

    # EMS department code (e.g. 62763), or a code typed in.
    code: Mapped[str] = mapped_column(String(50), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    # Full EMS department name and id.
    department: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    department_id: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    # The team the part belongs to (Team.id).
    team: Mapped[str] = mapped_column(String(50), default="", nullable=False, server_default="")
    # Derived: the union of the processes of its units, recomputed on every save of the organisation.
    processes: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    # Leader of the department (employee number), as typed in Settings > Organisation.
    lead_employee_id: Mapped[str] = mapped_column(String(50), default="", nullable=False,
                                                  server_default="")
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class Unit(BudgetMixin, TimestampMixin, Base):
    """A unit of a part (EMS: Team > Part > Unit), e.g. "PE/PF B1"."""

    __tablename__ = "unit"

    # EMS department code, or a code typed in.
    code: Mapped[str] = mapped_column(String(50), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    department: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    department_id: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    # The part the unit belongs to (Part.code).
    part: Mapped[str] = mapped_column(String(50), default="", nullable=False, index=True)
    # Process codes of the unit (one pasted row per unit and process).
    processes: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False,
                                                 server_default="[]")
    # Leader of the department (employee number), as typed in Settings > Organisation.
    lead_employee_id: Mapped[str] = mapped_column(String(50), default="", nullable=False,
                                                  server_default="")
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    note: Mapped[str] = mapped_column(String(1000), default="", nullable=False)
    updated_by: Mapped[str] = mapped_column(String(100), default="", nullable=False)


class Team(BudgetMixin, TimestampMixin, Base):
    __tablename__ = "team"

    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    lead_name: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    lead_employee_id: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    # Derived: the union of the processes of its parts, recomputed on every save of the organisation.
    processes: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    lines: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    location: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # The EMS department of the team (full name, code).
    department: Mapped[str] = mapped_column(String(300), default="", nullable=False,
                                            server_default="")
    department_code: Mapped[str] = mapped_column(String(50), default="", nullable=False,
                                                 server_default="")
    # The department (``Department.code``) the team belongs to; "" = not assigned yet.
    dept_code: Mapped[str] = mapped_column(String(50), default="", nullable=False, server_default="",
                                           index=True)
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
    # The team (Team.id) the machine belongs to; its Budget Team is the default of the EM No's.
    team: Mapped[str] = mapped_column(String(50), default="", nullable=False, server_default="", index=True)
    budget_code: Mapped[str] = mapped_column(String(50), default="", nullable=False, server_default="")
    budget_name: Mapped[str] = mapped_column(String(300), default="", nullable=False, server_default="")
