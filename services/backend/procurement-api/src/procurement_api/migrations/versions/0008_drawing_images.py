"""drawing images of a Qcode (FDM / Windchill, stored as WebP files)

Revision ID: 0008_drawing_images
Revises: 0007_units
Create Date: 2026-12-05 20:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008_drawing_images"
down_revision: str | None = "0007_units"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "drawing_image",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("qcode", sa.String(length=50), nullable=False),
        sa.Column("drawing_no", sa.String(length=100), nullable=False),
        sa.Column("drawing_oid", sa.String(length=100), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("bytes", sa.Integer(), nullable=False),
        sa.Column("thumb_bytes", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_drawing_image")),
        sa.UniqueConstraint("qcode", "drawing_oid", name=op.f("uq_drawing_image_qcode")),
    )
    op.create_index(op.f("ix_drawing_image_qcode"), "drawing_image", ["qcode"])
    op.create_index(op.f("ix_drawing_image_sha256"), "drawing_image", ["sha256"])


def downgrade() -> None:
    op.drop_index(op.f("ix_drawing_image_sha256"), table_name="drawing_image")
    op.drop_index(op.f("ix_drawing_image_qcode"), table_name="drawing_image")
    op.drop_table("drawing_image")
