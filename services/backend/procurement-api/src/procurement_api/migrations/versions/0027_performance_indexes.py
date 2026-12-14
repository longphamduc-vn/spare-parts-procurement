"""Indexes for requisition sorting/batch filtering and personnel team lookup.

Revision ID: 0027_performance_indexes
Revises: 0026_item_buyer
Create Date: 2026-12-13
"""

from __future__ import annotations

from alembic import op

revision = "0027_performance_indexes"
down_revision = "0026_item_buyer"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index(op.f("ix_requisition_batch_id"), "requisition", ["batch_id"], unique=False)
    op.create_index(op.f("ix_requisition_requested_at"), "requisition", ["requested_at"], unique=False)
    op.create_index(op.f("ix_personnel_team"), "personnel", ["team"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_personnel_team"), table_name="personnel")
    op.drop_index(op.f("ix_requisition_requested_at"), table_name="requisition")
    op.drop_index(op.f("ix_requisition_batch_id"), table_name="requisition")
