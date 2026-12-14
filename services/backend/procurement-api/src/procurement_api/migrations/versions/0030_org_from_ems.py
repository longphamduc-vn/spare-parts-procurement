"""Organisation from EMS (docs/plans/org-structure-plan.md, section 2).

* ``team``, ``part``, ``unit``: Budget Team (``budget_code``, ``budget_name``, editable by ADMIN)
  and ``ems_budget_code``, the budget department last read from EMS (for the warning).
* ``unit.processes``: the processes of the unit; part and team processes are derived from them.
* ``personnel.processes``: the processes of a person (was one, ``process``, which stays as the
  process they work on now). Filled with ``[process]`` when that is set.

Revision ID: 0030_org_from_ems
Revises: 0029_ems_binding
Create Date: 2026-12-14
"""

from __future__ import annotations

import json

import sqlalchemy as sa
from alembic import op

revision = "0030_org_from_ems"
down_revision = "0029_ems_binding"
branch_labels = None
depends_on = None

_BUDGET_TABLES = ("team", "part", "unit")


def _budget_columns() -> list[sa.Column]:  # type: ignore[type-arg]
    return [
        sa.Column("budget_code", sa.String(length=50), nullable=False, server_default=""),
        sa.Column("budget_name", sa.String(length=300), nullable=False, server_default=""),
        sa.Column("ems_budget_code", sa.String(length=50), nullable=False, server_default=""),
    ]


def upgrade() -> None:
    for table in _BUDGET_TABLES:
        with op.batch_alter_table(table) as batch:
            for column in _budget_columns():
                batch.add_column(column)
    with op.batch_alter_table("unit") as batch:
        batch.add_column(sa.Column("processes", sa.JSON(), nullable=False, server_default="[]"))
    with op.batch_alter_table("personnel") as batch:
        batch.add_column(sa.Column("processes", sa.JSON(), nullable=False, server_default="[]"))

    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT employee_no, process FROM personnel WHERE process != ''")).all()
    for employee_no, process in rows:
        bind.execute(sa.text("UPDATE personnel SET processes = :p WHERE employee_no = :e"),
                     {"p": json.dumps([process]), "e": employee_no})


def downgrade() -> None:
    with op.batch_alter_table("personnel") as batch:
        batch.drop_column("processes")
    with op.batch_alter_table("unit") as batch:
        batch.drop_column("processes")
    for table in _BUDGET_TABLES:
        with op.batch_alter_table(table) as batch:
            for name in ("ems_budget_code", "budget_name", "budget_code"):
                batch.drop_column(name)
