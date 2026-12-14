"""parts (Process > Part > Team) and the department of a team

Revision ID: 0006_parts
Revises: 0005_master_data
Create Date: 2026-12-05 18:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006_parts"
down_revision: str | None = "0005_master_data"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "part",
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("department", sa.String(length=300), nullable=False),
        sa.Column("department_id", sa.String(length=50), nullable=False),
        sa.Column("processes", sa.JSON(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("note", sa.String(length=1000), nullable=False),
        sa.Column("updated_by", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("code", name=op.f("pk_part")),
        sa.UniqueConstraint("name", name=op.f("uq_part_name")),
    )
    with op.batch_alter_table("team") as batch:
        batch.add_column(sa.Column("part", sa.String(length=50), server_default="", nullable=False))
        batch.add_column(sa.Column("department", sa.String(length=300), server_default="", nullable=False))
        batch.add_column(sa.Column("department_code", sa.String(length=50), server_default="", nullable=False))


def downgrade() -> None:
    with op.batch_alter_table("team") as batch:
        batch.drop_column("department_code")
        batch.drop_column("department")
        batch.drop_column("part")
    op.drop_table("part")
