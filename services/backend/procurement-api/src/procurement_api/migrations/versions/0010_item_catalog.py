"""item catalogue: EMS item master of the Q-codes procurement has looked up

Revision ID: 0010_item_catalog
Revises: 0009_department_leads
Create Date: 2026-12-07 14:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010_item_catalog"
down_revision: str | None = "0009_department_leads"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "item",
        sa.Column("item", sa.String(length=50), primary_key=True),
        sa.Column("item_desc", sa.Text(), nullable=False, server_default=""),
        sa.Column("catalog_group", sa.String(length=200), nullable=False, server_default=""),
        sa.Column("maker", sa.String(length=200), nullable=False, server_default=""),
        sa.Column("model", sa.String(length=200), nullable=False, server_default=""),
        sa.Column("inventory_item_id", sa.String(length=50), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_item_catalog_group", "item", ["catalog_group"])


def downgrade() -> None:
    op.drop_index("ix_item_catalog_group", table_name="item")
    op.drop_table("item")
