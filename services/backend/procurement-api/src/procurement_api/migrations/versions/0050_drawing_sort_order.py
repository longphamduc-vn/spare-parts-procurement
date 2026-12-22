"""Display order for drawing images so users can reorder thumbnails and pick the cover image.

Revision ID: 0050_drawing_sort_order
Revises: 0049_part_group_category
Create Date: 2026-12-22
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0050_drawing_sort_order"
down_revision: str | None = "0049_part_group_category"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("drawing_image") as batch:
        batch.add_column(sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"))


def downgrade() -> None:
    with op.batch_alter_table("drawing_image") as batch:
        batch.drop_column("sort_order")
