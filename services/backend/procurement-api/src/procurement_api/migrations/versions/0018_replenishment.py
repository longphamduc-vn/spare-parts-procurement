"""Add replenishment_doc (rules, substitute groups, prep lines) and item_note tables.

Revision ID: 0018_replenishment
Revises: 0017_requisitions
Create Date: 2026-12-11
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0018_replenishment"
down_revision = "0017_requisitions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "replenishment_doc",
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("id", sa.String(length=80), nullable=False),
        sa.Column("team", sa.String(length=50), nullable=False),
        sa.Column("item_code", sa.String(length=50), nullable=False),
        sa.Column("owner_sso_id", sa.String(length=100), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.String(length=100), nullable=False),
        sa.Column("updated_by", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("kind", "id", name=op.f("pk_replenishment_doc")),
    )
    op.create_index(op.f("ix_replenishment_doc_item_code"), "replenishment_doc", ["item_code"], unique=False)
    op.create_index(op.f("ix_replenishment_doc_owner_sso_id"), "replenishment_doc", ["owner_sso_id"],
                    unique=False)
    op.create_table(
        "item_note",
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("custom_name", sa.String(length=300), nullable=False),
        sa.Column("lead_time_days", sa.Integer(), nullable=False),
        sa.Column("updated_by", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("code", name=op.f("pk_item_note")),
    )


def downgrade() -> None:
    op.drop_table("item_note")
    op.drop_index(op.f("ix_replenishment_doc_owner_sso_id"), table_name="replenishment_doc")
    op.drop_index(op.f("ix_replenishment_doc_item_code"), table_name="replenishment_doc")
    op.drop_table("replenishment_doc")
