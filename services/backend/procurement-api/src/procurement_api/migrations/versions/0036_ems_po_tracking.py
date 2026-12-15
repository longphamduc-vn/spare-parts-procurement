"""EMS PO tracking (docs/plans/ems-po-tracking-plan.md): PO lines by WO number, issue transactions,
Admin corrections, the change log, and the sync's month blocks and runs.

Revision ID: 0036_ems_po_tracking
Revises: 0035_contacts
Create Date: 2026-12-15
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0036_ems_po_tracking"
down_revision: str | None = "0035_contacts"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "ems_issue",
        sa.Column("transaction_id", sa.String(length=40), nullable=False),
        sa.Column("block_month", sa.String(length=7), nullable=False),
        sa.Column("item", sa.String(length=40), nullable=False),
        sa.Column("issue_qty", sa.Float(), nullable=False),
        sa.Column("unit_price", sa.Float(), nullable=True),
        sa.Column("issue_date", sa.String(length=10), nullable=False),
        sa.Column("po_no", sa.String(length=40), nullable=False),
        sa.Column("wo_no", sa.String(length=40), nullable=False),
        sa.Column("em_no", sa.String(length=40), nullable=False),
        sa.Column("budget_dept_code", sa.String(length=40), nullable=False),
        sa.Column("raw", sa.JSON(), nullable=False),
        sa.Column("synced_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("transaction_id", name=op.f("pk_ems_issue")),
    )
    with op.batch_alter_table("ems_issue", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_ems_issue_block_month"), ["block_month"], unique=False)
        batch_op.create_index(batch_op.f("ix_ems_issue_item"), ["item"], unique=False)
        batch_op.create_index(batch_op.f("ix_ems_issue_po_no"), ["po_no"], unique=False)
        batch_op.create_index(batch_op.f("ix_ems_issue_wo_no"), ["wo_no"], unique=False)

    op.create_table(
        "ems_po_change",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("wo_no", sa.String(length=40), nullable=False),
        sa.Column("field", sa.String(length=40), nullable=False),
        sa.Column("old", sa.String(length=200), nullable=False),
        sa.Column("new", sa.String(length=200), nullable=False),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ems_po_change")),
    )
    with op.batch_alter_table("ems_po_change", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_ems_po_change_changed_at"), ["changed_at"], unique=False
        )
        batch_op.create_index(batch_op.f("ix_ems_po_change_wo_no"), ["wo_no"], unique=False)

    op.create_table(
        "ems_po_correction",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("wo_no", sa.String(length=40), nullable=False),
        sa.Column("field", sa.String(length=40), nullable=False),
        sa.Column("value", sa.String(length=200), nullable=False),
        sa.Column("ems_value", sa.String(length=200), nullable=False),
        sa.Column("updated_by", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ems_po_correction")),
        sa.UniqueConstraint("wo_no", "field", name=op.f("uq_ems_po_correction_wo_no")),
    )
    with op.batch_alter_table("ems_po_correction", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_ems_po_correction_wo_no"), ["wo_no"], unique=False)

    op.create_table(
        "ems_po_line",
        sa.Column("wo_no", sa.String(length=40), nullable=False),
        sa.Column("is_emergency", sa.Boolean(), nullable=False),
        sa.Column("block_month", sa.String(length=7), nullable=False),
        sa.Column("prv_no", sa.String(length=40), nullable=False),
        sa.Column("po_request_no", sa.String(length=40), nullable=False),
        sa.Column("po_no", sa.String(length=40), nullable=False),
        sa.Column("item", sa.String(length=40), nullable=False),
        sa.Column("item_desc", sa.Text(), nullable=False),
        sa.Column("request_qty", sa.Float(), nullable=False),
        sa.Column("po_qty", sa.Float(), nullable=False),
        sa.Column("receiving_qty", sa.Float(), nullable=False),
        sa.Column("issue_qty", sa.Float(), nullable=True),
        sa.Column("po_price", sa.Float(), nullable=True),
        sa.Column("po_cancel", sa.Boolean(), nullable=False),
        sa.Column("prv_status", sa.String(length=80), nullable=False),
        sa.Column("request_date", sa.String(length=10), nullable=False),
        sa.Column("po_date", sa.String(length=10), nullable=False),
        sa.Column("receiving_date", sa.String(length=10), nullable=False),
        sa.Column("delivery_confirm_date", sa.String(length=10), nullable=False),
        sa.Column("requestor_name", sa.String(length=120), nullable=False),
        sa.Column("requestor_dept", sa.String(length=200), nullable=False),
        sa.Column("budget_dept", sa.String(length=200), nullable=False),
        sa.Column("budget_dept_code", sa.String(length=40), nullable=False),
        sa.Column("em_no", sa.String(length=40), nullable=False),
        sa.Column("vendor_name", sa.String(length=200), nullable=False),
        sa.Column("status", sa.String(length=30), nullable=False),
        sa.Column("is_open", sa.Boolean(), nullable=False),
        sa.Column("ignored", sa.Boolean(), nullable=False),
        sa.Column("ignore_note", sa.String(length=500), nullable=False),
        sa.Column("ignored_by", sa.String(length=100), nullable=False),
        sa.Column("raw", sa.JSON(), nullable=False),
        sa.Column("synced_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("wo_no", name=op.f("pk_ems_po_line")),
    )
    with op.batch_alter_table("ems_po_line", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_ems_po_line_block_month"), ["block_month"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_ems_po_line_budget_dept_code"), ["budget_dept_code"], unique=False
        )
        batch_op.create_index(batch_op.f("ix_ems_po_line_is_open"), ["is_open"], unique=False)
        batch_op.create_index(batch_op.f("ix_ems_po_line_item"), ["item"], unique=False)
        batch_op.create_index(batch_op.f("ix_ems_po_line_po_no"), ["po_no"], unique=False)
        batch_op.create_index(
            batch_op.f("ix_ems_po_line_po_request_no"), ["po_request_no"], unique=False
        )
        batch_op.create_index(batch_op.f("ix_ems_po_line_prv_no"), ["prv_no"], unique=False)
        batch_op.create_index(batch_op.f("ix_ems_po_line_status"), ["status"], unique=False)

    op.create_table(
        "ems_sync_block",
        sa.Column("source", sa.String(length=20), nullable=False),
        sa.Column("month", sa.String(length=7), nullable=False),
        sa.Column("ok", sa.Boolean(), nullable=False),
        sa.Column("rows", sa.Integer(), nullable=False),
        sa.Column("error", sa.String(length=500), nullable=False),
        sa.Column("seconds", sa.Float(), nullable=False),
        sa.Column("loaded_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("source", "month", name=op.f("pk_ems_sync_block")),
    )
    op.create_table(
        "ems_sync_run",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("trigger", sa.String(length=20), nullable=False),
        sa.Column("started_by", sa.String(length=100), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("blocks_done", sa.Integer(), nullable=False),
        sa.Column("blocks_failed", sa.Integer(), nullable=False),
        sa.Column("lines_new", sa.Integer(), nullable=False),
        sa.Column("lines_changed", sa.Integer(), nullable=False),
        sa.Column("lines_closed", sa.Integer(), nullable=False),
        sa.Column("error", sa.String(length=500), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ems_sync_run")),
    )
    with op.batch_alter_table("ems_sync_run", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_ems_sync_run_started_at"), ["started_at"], unique=False
        )


def downgrade() -> None:
    with op.batch_alter_table("ems_sync_run", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_ems_sync_run_started_at"))

    op.drop_table("ems_sync_run")
    op.drop_table("ems_sync_block")
    with op.batch_alter_table("ems_po_line", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_ems_po_line_status"))
        batch_op.drop_index(batch_op.f("ix_ems_po_line_prv_no"))
        batch_op.drop_index(batch_op.f("ix_ems_po_line_po_request_no"))
        batch_op.drop_index(batch_op.f("ix_ems_po_line_po_no"))
        batch_op.drop_index(batch_op.f("ix_ems_po_line_item"))
        batch_op.drop_index(batch_op.f("ix_ems_po_line_is_open"))
        batch_op.drop_index(batch_op.f("ix_ems_po_line_budget_dept_code"))
        batch_op.drop_index(batch_op.f("ix_ems_po_line_block_month"))

    op.drop_table("ems_po_line")
    with op.batch_alter_table("ems_po_correction", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_ems_po_correction_wo_no"))

    op.drop_table("ems_po_correction")
    with op.batch_alter_table("ems_po_change", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_ems_po_change_wo_no"))
        batch_op.drop_index(batch_op.f("ix_ems_po_change_changed_at"))

    op.drop_table("ems_po_change")
    with op.batch_alter_table("ems_issue", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_ems_issue_wo_no"))
        batch_op.drop_index(batch_op.f("ix_ems_issue_po_no"))
        batch_op.drop_index(batch_op.f("ix_ems_issue_item"))
        batch_op.drop_index(batch_op.f("ix_ems_issue_block_month"))

    op.drop_table("ems_issue")
