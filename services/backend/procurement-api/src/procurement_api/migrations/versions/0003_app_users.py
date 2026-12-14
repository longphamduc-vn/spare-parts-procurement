"""app_users: users of procurement-web and their roles

Revision ID: 0003_app_users
Revises: 0002_user_sessions
Create Date: 2026-12-05
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_app_users"
down_revision: str | None = "0002_user_sessions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "app_users",
        sa.Column("sso_id", sa.String(length=100), nullable=False),
        sa.Column("user_id", sa.String(length=50), nullable=False),
        sa.Column("employee_number", sa.String(length=50), nullable=False),
        sa.Column("employee_name", sa.String(length=200), nullable=False),
        sa.Column("department_name", sa.String(length=200), nullable=False),
        sa.Column("role", sa.String(length=20), nullable=True),
        sa.Column("role_granted_by", sa.String(length=100), nullable=True),
        sa.Column("role_granted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("sso_id", name=op.f("pk_app_users")),
    )


def downgrade() -> None:
    op.drop_table("app_users")
