"""Add item_status, item_status_history, and item_watch tables.

Revision ID: 0012_item_status
Revises: 0011_item_category
Create Date: 2026-12-07
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0012_item_status"
down_revision = "0011_item_category"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "item_status",
        sa.Column("item", sa.String(length=50), primary_key=True),
        sa.Column("stop_po", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("disuse", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("aging", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("unit_price_status_code", sa.String(length=30), nullable=False, server_default=""),
        sa.Column("unit_price_flag", sa.String(length=10), nullable=False, server_default=""),
        sa.Column("transfer", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("transfer_qty", sa.Float(), nullable=False, server_default="0"),
        sa.Column("wait_repair", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("wait_repair_qty", sa.Float(), nullable=False, server_default="0"),
        sa.Column("po_opt_target", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("item_status_code", sa.String(length=50), nullable=False, server_default=""),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ref_price", sa.Float(), nullable=True),
        sa.Column("onhand_qty", sa.Float(), nullable=True),
        sa.Column("allocated_qty", sa.Float(), nullable=True),
        sa.Column("available_qty", sa.Float(), nullable=True),
        sa.Column("uom", sa.String(length=20), nullable=False, server_default=""),
        sa.Column("fdm_url", sa.Text(), nullable=False, server_default=""),
        sa.Column("hold_reason", sa.Text(), nullable=False, server_default=""),
        sa.Column("stop_po_reason", sa.Text(), nullable=False, server_default=""),
        sa.Column("price_reg_status", sa.String(length=120), nullable=False, server_default=""),
        sa.Column("unit_price_po", sa.Float(), nullable=True),
        sa.Column("alternate_item", sa.String(length=50), nullable=False, server_default=""),
        sa.Column("min_order_qty", sa.Float(), nullable=True),
        sa.Column("buy_item_type", sa.String(length=100), nullable=False, server_default=""),
        sa.Column("vendor_name", sa.String(length=200), nullable=False, server_default=""),
        sa.Column("request_qty", sa.Float(), nullable=True),
        sa.Column("po_standby_qty", sa.Float(), nullable=True),
        sa.Column("po_remained_qty", sa.Float(), nullable=True),
        sa.Column("detail_checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("status_changed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=False, server_default=""),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )

    op.create_table(
        "item_status_history",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("item", sa.String(length=50), nullable=False),
        sa.Column("field", sa.String(length=60), nullable=False),
        sa.Column("old_value", sa.Text(), nullable=False, server_default=""),
        sa.Column("new_value", sa.Text(), nullable=False, server_default=""),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("previous_checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("source", sa.String(length=20), nullable=False, server_default="manual"),
    )
    op.create_index("ix_item_status_history_item", "item_status_history", ["item"])
    op.create_index("ix_item_status_history_field", "item_status_history", ["field"])
    op.create_index("ix_item_status_history_changed_at", "item_status_history", ["changed_at"])

    op.create_table(
        "item_watch",
        sa.Column("item", sa.String(length=50), primary_key=True),
        sa.Column("registered_by", sa.String(length=100), nullable=False, server_default=""),
        sa.Column("registered_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("source", sa.String(length=50), nullable=False, server_default=""),
    )
    op.create_index("ix_item_watch_active", "item_watch", ["active"])


def downgrade() -> None:
    op.drop_index("ix_item_watch_active", table_name="item_watch")
    op.drop_table("item_watch")
    op.drop_index("ix_item_status_history_changed_at", table_name="item_status_history")
    op.drop_index("ix_item_status_history_field", table_name="item_status_history")
    op.drop_index("ix_item_status_history_item", table_name="item_status_history")
    op.drop_table("item_status_history")
    op.drop_table("item_status")
