"""History of role changes (who changed whose role, from what to what, when).

Revision ID: 0025_role_change
Revises: 0024_common_items
Create Date: 2026-12-11
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0025_role_change"
down_revision = "0024_common_items"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "role_change",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("sso_id", sa.String(length=100), nullable=False),
        sa.Column("old_role", sa.String(length=20), nullable=False),
        sa.Column("new_role", sa.String(length=20), nullable=False),
        sa.Column("changed_by", sa.String(length=100), nullable=False),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_role_change_sso_id", "role_change", ["sso_id"])


def downgrade() -> None:
    op.drop_index("ix_role_change_sso_id", table_name="role_change")
    op.drop_table("role_change")
