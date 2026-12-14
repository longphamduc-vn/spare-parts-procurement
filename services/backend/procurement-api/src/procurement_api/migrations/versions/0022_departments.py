"""Departments (Tech Team 1, Tech Team 2, Purchase Team, ...) and the department of each team.

Teams stored before get one default department, TECH-1 "Tech Team 1", so the data stays in one
department (docs/plans/permissions-plan.md).

Revision ID: 0022_departments
Revises: 0021_drop_buyer_role
Create Date: 2026-12-11
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0022_departments"
down_revision = "0021_drop_buyer_role"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "department",
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("note", sa.String(length=1000), nullable=False),
        sa.Column("updated_by", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("code", name=op.f("pk_department")),
        sa.UniqueConstraint("name", name=op.f("uq_department_name")),
    )
    with op.batch_alter_table("team") as batch:
        batch.add_column(sa.Column("dept_code", sa.String(length=50), nullable=False, server_default=""))
        batch.create_index(batch.f("ix_team_dept_code"), ["dept_code"])
    bind = op.get_bind()
    if bind.execute(sa.text("SELECT COUNT(*) FROM team")).scalar():
        bind.execute(sa.text(
            "INSERT INTO department (code, name, kind, active, note, updated_by, created_at, updated_at) "
            "VALUES ('TECH-1', 'Tech Team 1', 'TECH', :t, '', 'migration', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
        ), {"t": True})
        bind.execute(sa.text("UPDATE team SET dept_code = 'TECH-1'"))


def downgrade() -> None:
    with op.batch_alter_table("team") as batch:
        batch.drop_index(batch.f("ix_team_dept_code"))
        batch.drop_column("dept_code")
    op.drop_table("department")
