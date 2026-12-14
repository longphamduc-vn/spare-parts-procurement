"""Purchaser assignment of an item (EMS item-popup): buyer, PO ownership, PO type.

Revision ID: 0026_item_buyer
Revises: 0025_role_change
Create Date: 2026-12-12
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0026_item_buyer"
down_revision = "0025_role_change"
branch_labels = None
depends_on = None

_TEXT = (("buyer_id", 30), ("buyer_name", 200), ("po_ownership", 50), ("po_type_code", 20))


def upgrade() -> None:
    with op.batch_alter_table("item_status") as t:
        for name, size in _TEXT:
            t.add_column(sa.Column(name, sa.String(length=size), nullable=False, server_default=""))
        t.add_column(sa.Column("buyer_checked_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("item_status") as t:
        t.drop_column("buyer_checked_at")
        for name, _ in reversed(_TEXT):
            t.drop_column(name)
