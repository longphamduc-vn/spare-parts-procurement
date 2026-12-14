"""item category table and item.category_code column

Revision ID: 0011_item_category
Revises: 0010_item_catalog
Create Date: 2026-12-07 16:30:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011_item_category"
down_revision: str | None = "0010_item_catalog"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "item_category",
        sa.Column("code", sa.String(length=50), primary_key=True),
        sa.Column("description", sa.String(length=200), nullable=False, server_default=""),
        sa.Column("catalog_group_id", sa.String(length=50), nullable=False, server_default=""),
        sa.Column("unique_no", sa.String(length=20), nullable=False, server_default=""),
        sa.Column("item_count", sa.Integer(), nullable=True),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=False, server_default=""),
        sa.Column("maybe_truncated", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    with op.batch_alter_table("item") as batch_op:
        batch_op.add_column(
            sa.Column("category_code", sa.String(length=50), nullable=False, server_default="")
        )
        batch_op.create_index("ix_item_category_code", ["category_code"])


def downgrade() -> None:
    with op.batch_alter_table("item") as batch_op:
        batch_op.drop_index("ix_item_category_code")
        batch_op.drop_column("category_code")
    op.drop_table("item_category")
