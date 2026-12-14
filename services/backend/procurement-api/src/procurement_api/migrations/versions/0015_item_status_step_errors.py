"""Add step_errors column to item_status.

Revision ID: 0015_item_status_step_errors
Revises: 0014_item_status_engine
Create Date: 2026-12-08
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0015_item_status_step_errors"
down_revision = "0014_item_status_engine"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("item_status") as batch:
        batch.add_column(sa.Column("step_errors", sa.Text(), nullable=False, server_default=""))


def downgrade() -> None:
    with op.batch_alter_table("item_status") as batch:
        batch.drop_column("step_errors")
