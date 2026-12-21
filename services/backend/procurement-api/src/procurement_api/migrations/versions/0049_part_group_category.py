"""A part group belongs to a category (Diaphragm for Lower Diaphragm), set where the EMS catalog
group of its codes is wrong or too wide.

Revision ID: 0049_part_group_category
Revises: 0048_ebom
Create Date: 2026-12-21
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0049_part_group_category"
down_revision: str | None = "0048_ebom"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("part_group") as batch:
        batch.add_column(sa.Column("category", sa.String(100), nullable=False, server_default=""))


def downgrade() -> None:
    with op.batch_alter_table("part_group") as batch:
        batch.drop_column("category")
