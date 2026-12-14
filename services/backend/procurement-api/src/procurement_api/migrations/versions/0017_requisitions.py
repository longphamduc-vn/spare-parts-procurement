"""Add requisition and requisition_event tables (purchase requisitions and their review history).

Revision ID: 0017_requisitions
Revises: 0016_item_team_stock
Create Date: 2026-12-11
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0017_requisitions"
down_revision = "0016_item_team_stock"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "requisition",
        sa.Column("id", sa.String(length=50), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("review_stage", sa.String(length=20), nullable=False),
        sa.Column("team", sa.String(length=50), nullable=False),
        sa.Column("item_code", sa.String(length=50), nullable=False),
        sa.Column("batch_id", sa.String(length=50), nullable=False),
        sa.Column("requestor_employee_id", sa.String(length=50), nullable=False),
        sa.Column("requestor_sso_id", sa.String(length=100), nullable=False),
        sa.Column("requested_at", sa.String(length=40), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.String(length=100), nullable=False),
        sa.Column("updated_by", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_requisition")),
    )
    for col in ("status", "team", "item_code", "requestor_employee_id"):
        op.create_index(op.f(f"ix_requisition_{col}"), "requisition", [col], unique=False)
    op.create_table(
        "requisition_event",
        sa.Column("seq", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("requisition_id", sa.String(length=50), nullable=False),
        sa.Column("event_id", sa.String(length=80), nullable=False),
        sa.Column("action", sa.String(length=30), nullable=False),
        sa.Column("role", sa.String(length=20), nullable=False),
        sa.Column("stage", sa.String(length=20), nullable=False),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column("by_sso_id", sa.String(length=100), nullable=False),
        sa.Column("by_employee_id", sa.String(length=50), nullable=False),
        sa.Column("by_name", sa.String(length=200), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.ForeignKeyConstraint(["requisition_id"], ["requisition.id"], ondelete="CASCADE",
                                name=op.f("fk_requisition_event_requisition_id_requisition")),
        sa.PrimaryKeyConstraint("seq", name=op.f("pk_requisition_event")),
    )
    op.create_index(op.f("ix_requisition_event_requisition_id"), "requisition_event",
                    ["requisition_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_requisition_event_requisition_id"), table_name="requisition_event")
    op.drop_table("requisition_event")
    for col in ("status", "team", "item_code", "requestor_employee_id"):
        op.drop_index(op.f(f"ix_requisition_{col}"), table_name="requisition")
    op.drop_table("requisition")
