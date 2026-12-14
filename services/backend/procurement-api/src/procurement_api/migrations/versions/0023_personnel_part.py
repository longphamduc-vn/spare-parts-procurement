"""The part of each person (positions: department > team > part > process).

Revision ID: 0023_personnel_part
Revises: 0022_departments
Create Date: 2026-12-11
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0023_personnel_part"
down_revision = "0022_departments"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("personnel") as batch:
        batch.add_column(sa.Column("part", sa.String(length=50), nullable=False, server_default=""))


def downgrade() -> None:
    with op.batch_alter_table("personnel") as batch:
        batch.drop_column("part")
