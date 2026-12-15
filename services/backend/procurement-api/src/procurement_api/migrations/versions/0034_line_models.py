"""Models belong to a line: ``line.models`` (a list) in place of ``em_no.model_product``.

A line makes several models; a machine (EM No) has none of its own. No data is moved: the
column was not in use yet.

Revision ID: 0034_line_models
Revises: 0033_em_no_shop
Create Date: 2026-12-15
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0034_line_models"
down_revision = "0033_em_no_shop"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("line") as batch:
        batch.add_column(sa.Column("models", sa.JSON(), nullable=False, server_default="[]"))
    with op.batch_alter_table("em_no") as batch:
        batch.drop_column("model_product")


def downgrade() -> None:
    with op.batch_alter_table("em_no") as batch:
        batch.add_column(sa.Column("model_product", sa.String(200), nullable=False, server_default=""))
    with op.batch_alter_table("line") as batch:
        batch.drop_column("models")
