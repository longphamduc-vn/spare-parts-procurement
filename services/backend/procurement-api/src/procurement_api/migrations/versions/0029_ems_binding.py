"""The EMS base URL a database belongs to (one row), so simulator and real EMS data never mix.

Revision ID: 0029_ems_binding
Revises: 0028_drawing_upload
Create Date: 2026-12-14
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0029_ems_binding"
down_revision = "0028_drawing_upload"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ems_binding",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("ems_base_url", sa.String(500), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ems_binding")),
    )


def downgrade() -> None:
    op.drop_table("ems_binding")
