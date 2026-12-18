"""org.ems_name: the name EMS gives a node (a plant: defaultOrgName of the login).

Revision ID: 0040_org_ems_name
Revises: 0039_org_tree
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0040_org_ems_name"
down_revision: str | None = "0039_org_tree"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("org") as batch:
        batch.add_column(sa.Column("ems_name", sa.String(300), nullable=False, server_default=""))


def downgrade() -> None:
    with op.batch_alter_table("org") as batch:
        batch.drop_column("ems_name")
