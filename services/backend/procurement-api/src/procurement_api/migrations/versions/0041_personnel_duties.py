"""personnel.duties and cc: the purchase-side tasks of a person (Purchaser, Master Code,
Appraisal), for which they are mailed, and who is copied on those mails.

Revision ID: 0041_personnel_duties
Revises: 0040_org_ems_name
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0041_personnel_duties"
down_revision: str | None = "0040_org_ems_name"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("personnel") as batch:
        batch.add_column(sa.Column("duties", sa.JSON(), nullable=False, server_default="[]"))
        batch.add_column(sa.Column("cc", sa.String(1000), nullable=False, server_default=""))


def downgrade() -> None:
    with op.batch_alter_table("personnel") as batch:
        batch.drop_column("cc")
        batch.drop_column("duties")
