"""Add requisition_counter table (requisition numbers given by the API).

Revision ID: 0020_requisition_counter
Revises: 0019_app_config
Create Date: 2026-12-11
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0020_requisition_counter"
down_revision = "0019_app_config"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "requisition_counter",
        sa.Column("year", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("last", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("year", name=op.f("pk_requisition_counter")),
    )


def downgrade() -> None:
    op.drop_table("requisition_counter")
