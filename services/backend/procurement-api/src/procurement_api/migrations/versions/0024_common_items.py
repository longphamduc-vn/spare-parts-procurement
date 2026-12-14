"""Items common to the processes of a department, marked by its LEC.

Revision ID: 0024_common_items
Revises: 0023_personnel_part
Create Date: 2026-12-11
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0024_common_items"
down_revision = "0023_personnel_part"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "common_item",
        sa.Column("dept_code", sa.String(length=50), primary_key=True),
        sa.Column("item_code", sa.String(length=50), primary_key=True),
        sa.Column("marked_by", sa.String(length=100), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("common_item")
