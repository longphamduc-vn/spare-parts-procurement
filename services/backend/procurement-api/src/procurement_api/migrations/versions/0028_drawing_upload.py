"""Drawing images uploaded by users: source, hidden flag and uploader.

Revision ID: 0028_drawing_upload
Revises: 0027_performance_indexes
Create Date: 2026-12-13
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0028_drawing_upload"
down_revision = "0027_performance_indexes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("drawing_image") as batch:
        batch.add_column(sa.Column("source", sa.String(10), nullable=False, server_default="fdm"))
        batch.add_column(sa.Column("hidden", sa.Boolean(), nullable=False, server_default=sa.false()))
        batch.add_column(sa.Column("uploaded_by", sa.String(100), nullable=False, server_default=""))


def downgrade() -> None:
    with op.batch_alter_table("drawing_image") as batch:
        batch.drop_column("uploaded_by")
        batch.drop_column("hidden")
        batch.drop_column("source")
