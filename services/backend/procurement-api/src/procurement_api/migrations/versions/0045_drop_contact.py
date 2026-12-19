"""Contacts live on the person (design v7): tasks in person_duty, item categories in
person_category, addresses in person.contact_email / contact_cc. The contact table goes.

Its rows are not carried over: contacts are entered again (a new database).

Revision ID: 0045_drop_contact
Revises: 0044_person
Create Date: 2026-12-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0045_drop_contact"
down_revision: str | None = "0044_person"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_table("contact")


def downgrade() -> None:
    op.create_table(
        "contact",
        sa.Column("role", sa.String(20), primary_key=True),
        sa.Column("employee_no", sa.String(50), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("email", sa.String(500), nullable=False),
        sa.Column("cc", sa.String(1000), nullable=False, server_default=""),
        sa.Column("scope", sa.JSON(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("ems_person_id", sa.String(50), nullable=False, server_default=""),
        sa.Column("handles_quote", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("updated_by", sa.String(100), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
