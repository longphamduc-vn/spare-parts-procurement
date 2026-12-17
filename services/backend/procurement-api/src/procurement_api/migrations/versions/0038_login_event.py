"""Login log: login_event table.

Revision ID: 0038_login_event
Revises: 0037_contact_handles_quote
Create Date: 2026-12-17
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0038_login_event"
down_revision: str | None = "0037_contact_handles_quote"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "login_event",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("event", sa.String(10), nullable=False),
        sa.Column("method", sa.String(10), nullable=False),
        sa.Column("sso_id", sa.String(100), nullable=False, server_default=""),
        sa.Column("employee_number", sa.String(50), nullable=False, server_default=""),
        sa.Column("employee_name", sa.String(200), nullable=False, server_default=""),
        sa.Column("code", sa.String(60), nullable=False, server_default=""),
        sa.Column("client_ip", sa.String(64), nullable=False, server_default=""),
        sa.Column("user_agent", sa.String(300), nullable=False, server_default=""),
    )
    op.create_index("ix_login_event_at", "login_event", ["at"])
    op.create_index("ix_login_event_sso_id", "login_event", ["sso_id"])


def downgrade() -> None:
    op.drop_index("ix_login_event_sso_id", table_name="login_event")
    op.drop_index("ix_login_event_at", table_name="login_event")
    op.drop_table("login_event")
