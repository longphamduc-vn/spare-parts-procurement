"""EM No shop: character 3 of the code, in place of zone.

``em_no.shop`` was typed by hand and ``em_no.zone`` was read from character 3. Character 3 is the
shop: ``shop`` now holds it (derived on every save, like factory to line) and ``zone`` goes. Rows
whose code could not be decoded keep the shop they had.

Revision ID: 0033_em_no_shop
Revises: 0032_requisition_purpose
Create Date: 2026-12-15
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0033_em_no_shop"
down_revision = "0032_requisition_purpose"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("UPDATE em_no SET shop = zone WHERE zone <> ''")
    with op.batch_alter_table("em_no") as batch:
        batch.drop_column("zone")


def downgrade() -> None:
    with op.batch_alter_table("em_no") as batch:
        batch.add_column(sa.Column("zone", sa.String(10), nullable=False, server_default=""))
    # Only a decoded code has a derived shop; the typed shop it replaced is not known any more.
    op.execute("UPDATE em_no SET zone = shop, shop = '' WHERE length(em_no) = 14 AND shop = substr(em_no, 3, 1)")
