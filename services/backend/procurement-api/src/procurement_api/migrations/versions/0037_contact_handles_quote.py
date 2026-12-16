"""Add handles_quote flag to contact table.

Revision ID: 0037_contact_handles_quote
Revises: 0036_ems_po_tracking
Create Date: 2026-12-15
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0037_contact_handles_quote"
down_revision: str | None = "0036_ems_po_tracking"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "contact",
        sa.Column("handles_quote", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    # Purchasers stored before the flag keep counting as assigned buyers: only new ones start unset.
    contact = sa.table("contact", sa.column("role", sa.String), sa.column("active", sa.Boolean), sa.column("handles_quote", sa.Boolean))
    op.execute(contact.update().where(contact.c.role == "PURCHASER", contact.c.active == sa.true()).values(handles_quote=True))


def downgrade() -> None:
    op.drop_column("contact", "handles_quote")
