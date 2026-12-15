"""Requisition purpose: a purchase, or only a quote (docs/plans/quote-only-requisition-plan.md).

``requisition.purpose`` (indexed) is copied from the document like ``status``; every existing
requisition is a purchase. The new status ``QUOTED`` needs no schema change.

Revision ID: 0032_requisition_purpose
Revises: 0031_em_no_structure
Create Date: 2026-12-15
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0032_requisition_purpose"
down_revision = "0031_em_no_structure"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("requisition") as batch:
        batch.add_column(sa.Column("purpose", sa.String(20), nullable=False, server_default="PURCHASE"))
        batch.create_index("ix_requisition_purpose", ["purpose"])


def downgrade() -> None:
    with op.batch_alter_table("requisition") as batch:
        batch.drop_index("ix_requisition_purpose")
        batch.drop_column("purpose")
