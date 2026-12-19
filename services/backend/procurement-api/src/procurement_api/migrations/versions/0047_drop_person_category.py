"""Contacts no longer pick item categories: every contact handles every category, so
person_category goes.

Revision ID: 0047_drop_person_category
Revises: 0046_equipment
Create Date: 2026-12-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0047_drop_person_category"
down_revision: str | None = "0046_equipment"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_table("person_category")


def downgrade() -> None:
    op.create_table(
        "person_category",
        sa.Column("employee_no", sa.String(50),
                  sa.ForeignKey("person.employee_no", name="fk_person_category_employee_no_person", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("category_code", sa.String(50), primary_key=True),
    )
