"""BUYER is no longer a role: users granted it go back to the default role.

Revision ID: 0021_drop_buyer_role
Revises: 0020_requisition_counter
Create Date: 2026-12-11
"""

from __future__ import annotations

from alembic import op

revision = "0021_drop_buyer_role"
down_revision = "0020_requisition_counter"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("UPDATE app_users SET role = NULL, role_granted_by = NULL, role_granted_at = NULL "
               "WHERE role = 'BUYER'")


def downgrade() -> None:
    # Who had BUYER is not kept.
    pass
