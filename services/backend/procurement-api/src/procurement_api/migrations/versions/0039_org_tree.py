"""One organisation tree: org and org_process replace department, team, part and unit.

The old rows are not carried over: the organisation is entered again (Settings > Organisation).

Revision ID: 0039_org_tree
Revises: 0038_login_event
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0039_org_tree"
down_revision: str | None = "0038_login_event"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD_TABLES = ("unit", "part", "team", "department")


def upgrade() -> None:
    for table in OLD_TABLES:
        op.drop_table(table)
    op.create_table(
        "org",
        sa.Column("code", sa.String(50), primary_key=True),
        sa.Column("level", sa.String(20), nullable=False),
        sa.Column("parent_code", sa.String(50), sa.ForeignKey("org.code", name="fk_org_parent_code_org"),
                  nullable=True),
        sa.Column("ems_code", sa.String(50), nullable=True),
        sa.Column("budget_code", sa.String(50), sa.ForeignKey("org.code", name="fk_org_budget_code_org"),
                  nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("note", sa.String(1000), nullable=False, server_default=""),
        sa.Column("updated_by", sa.String(100), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_org_level", "org", ["level"])
    op.create_index("ix_org_parent_code", "org", ["parent_code"])
    op.create_index("ix_org_budget_code", "org", ["budget_code"])
    op.create_table(
        "org_process",
        sa.Column("org_code", sa.String(50),
                  sa.ForeignKey("org.code", name="fk_org_process_org_code_org", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("process_code", sa.String(20),
                  sa.ForeignKey("process.code", name="fk_org_process_process_code_process"), primary_key=True),
        sa.Column("sort_order", sa.Integer(), nullable=True),
        sa.UniqueConstraint("org_code", "sort_order", name="uq_org_process_org_code_sort_order"),
    )


def _text(name: str, size: int) -> "sa.Column[str]":
    return sa.Column(name, sa.String(size), nullable=False, server_default="")


def _stamps() -> "list[sa.Column[object]]":
    return [sa.Column("updated_by", sa.String(100), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False)]


def _budget() -> "list[sa.Column[str]]":
    return [_text("budget_code", 50), _text("budget_name", 300), _text("ems_budget_code", 50)]


def downgrade() -> None:
    """The old tables come back empty: the tree is not split again."""
    op.drop_table("org_process")
    op.drop_index("ix_org_budget_code", table_name="org")
    op.drop_index("ix_org_parent_code", table_name="org")
    op.drop_index("ix_org_level", table_name="org")
    op.drop_table("org")
    op.create_table(
        "department", sa.Column("code", sa.String(50), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False, unique=True), sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False), sa.Column("note", sa.String(1000), nullable=False), *_stamps(),
    )
    op.create_table(
        "team", sa.Column("id", sa.String(50), primary_key=True),
        sa.Column("code", sa.String(50), nullable=False, unique=True),
        sa.Column("name", sa.String(200), nullable=False, unique=True),
        sa.Column("lead_name", sa.String(200), nullable=False), sa.Column("lead_employee_id", sa.String(50), nullable=False),
        sa.Column("processes", sa.JSON(), nullable=False), sa.Column("lines", sa.JSON(), nullable=False),
        sa.Column("location", sa.String(200), nullable=False), sa.Column("active", sa.Boolean(), nullable=False),
        *_stamps(), _text("department", 300), _text("department_code", 50), _text("dept_code", 50), *_budget(),
    )
    op.create_index("ix_team_dept_code", "team", ["dept_code"])
    op.create_table(
        "part", sa.Column("code", sa.String(50), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False, unique=True),
        sa.Column("department", sa.String(300), nullable=False), sa.Column("department_id", sa.String(50), nullable=False),
        sa.Column("processes", sa.JSON(), nullable=False), sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("note", sa.String(1000), nullable=False), *_stamps(), _text("team", 50), _text("lead_employee_id", 50),
        *_budget(),
    )
    op.create_table(
        "unit", sa.Column("code", sa.String(50), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False, unique=True),
        sa.Column("department", sa.String(300), nullable=False), sa.Column("department_id", sa.String(50), nullable=False),
        sa.Column("part", sa.String(50), nullable=False), sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("note", sa.String(1000), nullable=False), *_stamps(), _text("lead_employee_id", 50), *_budget(),
        sa.Column("processes", sa.JSON(), nullable=False, server_default="[]"),
    )
    op.create_index("ix_unit_part", "unit", ["part"])
