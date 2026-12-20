"""process as in the v7 design: no sort_order (a team orders its processes in org_process), is_active.

Revision ID: 0042_process_v7
Revises: 0041_personnel_duties
Create Date: 2026-12-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0042_process_v7"
down_revision: str | None = "0041_personnel_duties"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    is_sqlite = op.get_bind().dialect.name == "sqlite"
    if is_sqlite:
        op.execute("PRAGMA foreign_keys=OFF")
    try:
        with op.batch_alter_table("process") as batch:
            batch.drop_column("sort_order")
            batch.alter_column("active", new_column_name="is_active")
    finally:
        if is_sqlite:
            op.execute("PRAGMA foreign_keys=ON")


def downgrade() -> None:
    is_sqlite = op.get_bind().dialect.name == "sqlite"
    if is_sqlite:
        op.execute("PRAGMA foreign_keys=OFF")
    try:
        with op.batch_alter_table("process") as batch:
            batch.alter_column("is_active", new_column_name="active")
            batch.add_column(sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"))
    finally:
        if is_sqlite:
            op.execute("PRAGMA foreign_keys=ON")
