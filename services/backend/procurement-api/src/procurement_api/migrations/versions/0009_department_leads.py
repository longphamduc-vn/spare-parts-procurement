"""leader of a part and of a unit (Settings > Organisation)

Revision ID: 0009_department_leads
Revises: 0008_drawing_images
Create Date: 2026-12-07 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009_department_leads"
down_revision: str | None = "0008_drawing_images"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    for table in ("part", "unit"):
        with op.batch_alter_table(table) as batch:
            batch.add_column(sa.Column("lead_employee_id", sa.String(length=50), nullable=False,
                                       server_default=""))


def downgrade() -> None:
    for table in ("part", "unit"):
        with op.batch_alter_table(table) as batch:
            batch.drop_column("lead_employee_id")
