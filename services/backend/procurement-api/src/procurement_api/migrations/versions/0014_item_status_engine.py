"""Add Q-code verification & interlock engine columns to item_status.

Revision ID: 0014_item_status_engine
Revises: 0013_item_status_stop_po_detail
Create Date: 2026-12-08
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0014_item_status_engine"
down_revision = "0013_item_status_stop_po_detail"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("item_status") as batch:
        batch.add_column(sa.Column("red_flag", sa.Boolean(), nullable=False, server_default=sa.false()))
        batch.add_column(sa.Column("ref_price_repair", sa.Float(), nullable=True))
        batch.add_column(sa.Column("ref_price_reuse", sa.Float(), nullable=True))
        batch.add_column(sa.Column("stock_transfer_qty", sa.Float(), nullable=True))
        batch.add_column(sa.Column("stock_repair_request_qty", sa.Float(), nullable=True))
        batch.add_column(sa.Column("stock_wait_repair_qty", sa.Float(), nullable=True))
        batch.add_column(sa.Column("stock_checked_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(
            sa.Column("quality_mgt_target", sa.Boolean(), nullable=False, server_default=sa.false())
        )
        batch.add_column(sa.Column("stop_po_desc", sa.Text(), nullable=False, server_default=""))
        batch.add_column(
            sa.Column("stop_po_requestor", sa.String(100), nullable=False, server_default="")
        )
        batch.add_column(
            sa.Column("stop_po_implemented_at", sa.String(30), nullable=False, server_default="")
        )
        batch.add_column(sa.Column("unit_price_po_exact", sa.Float(), nullable=True))
        batch.add_column(sa.Column("price_by_site", sa.Text(), nullable=False, server_default=""))
        batch.add_column(sa.Column("lowest_unit_price", sa.Float(), nullable=True))
        batch.add_column(
            sa.Column("lowest_unit_price_org", sa.String(10), nullable=False, server_default="")
        )
        batch.add_column(sa.Column("unit_price_gap_pct", sa.Float(), nullable=True))
        batch.add_column(sa.Column("price_checked_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("lead_time_days", sa.Float(), nullable=True))
        batch.add_column(sa.Column("target_checked_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("item_status") as batch:
        batch.drop_column("target_checked_at")
        batch.drop_column("lead_time_days")
        batch.drop_column("price_checked_at")
        batch.drop_column("unit_price_gap_pct")
        batch.drop_column("lowest_unit_price_org")
        batch.drop_column("lowest_unit_price")
        batch.drop_column("price_by_site")
        batch.drop_column("unit_price_po_exact")
        batch.drop_column("stop_po_implemented_at")
        batch.drop_column("stop_po_requestor")
        batch.drop_column("stop_po_desc")
        batch.drop_column("quality_mgt_target")
        batch.drop_column("stock_checked_at")
        batch.drop_column("stock_wait_repair_qty")
        batch.drop_column("stock_repair_request_qty")
        batch.drop_column("stock_transfer_qty")
        batch.drop_column("ref_price_reuse")
        batch.drop_column("ref_price_repair")
        batch.drop_column("red_flag")
