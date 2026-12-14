"""personnel: people of the procurement workflow (Settings > People)

Revision ID: 0004_personnel
Revises: 0003_app_users
Create Date: 2026-12-05
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_personnel"
down_revision: str | None = "0003_app_users"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "personnel",
        sa.Column("employee_no", sa.String(length=50), nullable=False),
        sa.Column("sso_id", sa.String(length=100), nullable=True),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("email", sa.String(length=200), nullable=False),
        sa.Column("phone", sa.String(length=100), nullable=False),
        sa.Column("title", sa.String(length=100), nullable=False),
        sa.Column("department", sa.String(length=200), nullable=False),
        sa.Column("department_code", sa.String(length=50), nullable=False),
        sa.Column("ems_user_id", sa.String(length=50), nullable=False),
        sa.Column("ems_person_id", sa.String(length=50), nullable=False),
        sa.Column("role", sa.String(length=20), nullable=False),
        sa.Column("process", sa.String(length=50), nullable=False),
        sa.Column("team", sa.String(length=200), nullable=False),
        sa.Column("notes", sa.String(length=1000), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("source", sa.String(length=20), nullable=False),
        sa.Column("ems_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("employee_no", name=op.f("pk_personnel")),
    )
    op.create_index(op.f("ix_personnel_sso_id"), "personnel", ["sso_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_personnel_sso_id"), table_name="personnel")
    op.drop_table("personnel")
