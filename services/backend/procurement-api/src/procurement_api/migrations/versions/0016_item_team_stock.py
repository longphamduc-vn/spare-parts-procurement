"""Add item_team_stock table for temporary per-team stock and issuing breakdown.

Revision ID: 0016_item_team_stock
Revises: 0015_item_status_step_errors
Create Date: 2026-12-09
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0016_item_team_stock"
down_revision = "0015_item_status_step_errors"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "item_team_stock",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("item", sa.String(length=50), nullable=False),
        sa.Column("department_code", sa.String(length=50), server_default="", nullable=False),
        sa.Column("department_name", sa.String(length=150), server_default="", nullable=False),
        sa.Column("onhand_qty", sa.Integer(), server_default="0", nullable=False),
        sa.Column("issuing_qty", sa.Integer(), server_default="0", nullable=False),
        sa.Column("note", sa.Text(), server_default="", nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("item", "department_code", "department_name", name="uq_item_team_stock_dept"),
    )
    op.create_index("ix_item_team_stock_item", "item_team_stock", ["item"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_item_team_stock_item", table_name="item_team_stock")
    op.drop_table("item_team_stock")
