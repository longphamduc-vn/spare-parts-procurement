"""Add stop_po_detail column to item_status.

Revision ID: 0013_item_status_stop_po_detail
Revises: 0012_item_status
Create Date: 2026-12-07
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0013_item_status_stop_po_detail"
down_revision = "0012_item_status"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("item_status") as batch:
        batch.add_column(
            sa.Column("stop_po_detail", sa.Boolean(), nullable=False, server_default=sa.false())
        )


def downgrade() -> None:
    with op.batch_alter_table("item_status") as batch:
        batch.drop_column("stop_po_detail")
