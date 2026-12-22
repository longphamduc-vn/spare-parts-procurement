"""Negative cache table for Q-codes where FDM returned no drawings.

Revision ID: 0051_drawing_miss
Revises: 0050_drawing_sort_order
Create Date: 2026-12-22
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0051_drawing_miss"
down_revision: str | None = "0050_drawing_sort_order"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "drawing_miss",
        sa.Column("qcode", sa.String(length=50), primary_key=True),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("drawing_miss")
