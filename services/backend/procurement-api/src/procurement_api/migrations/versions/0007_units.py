"""units (Team > Part > Unit, as in EMS): parts belong to a team, units to a part

Revision ID: 0007_units
Revises: 0006_parts
Create Date: 2026-12-05 19:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007_units"
down_revision: str | None = "0006_parts"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "unit",
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("department", sa.String(length=300), nullable=False),
        sa.Column("department_id", sa.String(length=50), nullable=False),
        sa.Column("part", sa.String(length=50), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("note", sa.String(length=1000), nullable=False),
        sa.Column("updated_by", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("code", name=op.f("pk_unit")),
        sa.UniqueConstraint("name", name=op.f("uq_unit_name")),
    )
    op.create_index(op.f("ix_unit_part"), "unit", ["part"])
    with op.batch_alter_table("part") as batch:
        batch.add_column(sa.Column("team", sa.String(length=50), server_default="", nullable=False))
    with op.batch_alter_table("team") as batch:
        batch.drop_column("part")


def downgrade() -> None:
    with op.batch_alter_table("team") as batch:
        batch.add_column(sa.Column("part", sa.String(length=50), server_default="", nullable=False))
    with op.batch_alter_table("part") as batch:
        batch.drop_column("team")
    op.drop_index(op.f("ix_unit_part"), table_name="unit")
    op.drop_table("unit")
