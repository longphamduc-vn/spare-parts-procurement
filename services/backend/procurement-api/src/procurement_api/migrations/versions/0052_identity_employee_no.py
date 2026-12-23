"""A user is stored by employee number, not by login name (SSO and Windows may give different ones).

The owner of a prep line moves to ``owner_employee_no``; ``requisition.requestor_sso_id`` goes
(``requestor_employee_id`` decides). Login names already stored as owner or "by" become the
employee number of the person in People who has that login name; others are left as they are.

Revision ID: 0052_identity_employee_no
Revises: 0051_drawing_miss
Create Date: 2026-12-22
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0052_identity_employee_no"
down_revision: str | None = "0051_drawing_miss"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

#: (table, column) that held the login name of the user who acted.
ACTOR_COLUMNS = (
    ("replenishment_doc", "owner_employee_no"),
    ("replenishment_doc", "created_by"),
    ("replenishment_doc", "updated_by"),
    ("item_note", "updated_by"),
    ("common_item", "marked_by"),
    ("requisition", "created_by"),
    ("requisition", "updated_by"),
    ("drawing_image", "uploaded_by"),
    ("item_watch", "registered_by"),
    ("app_config", "updated_by"),
    ("ems_po_line", "ignored_by"),
    ("ems_po_correction", "updated_by"),
    ("ems_sync_run", "started_by"),
)


def _to_employee_no(table: str, column: str) -> None:
    person = f"SELECT p.employee_no FROM person p WHERE p.sso_id = lower({table}.{column})"
    op.execute(f"UPDATE {table} SET {column} = ({person}) WHERE {column} <> '' AND EXISTS ({person})")


def upgrade() -> None:
    op.drop_index("ix_replenishment_doc_owner_sso_id", table_name="replenishment_doc")
    with op.batch_alter_table("replenishment_doc") as batch:
        batch.alter_column("owner_sso_id", new_column_name="owner_employee_no",
                           existing_type=sa.String(length=100), existing_nullable=False)
    op.create_index("ix_replenishment_doc_owner_employee_no", "replenishment_doc", ["owner_employee_no"])
    with op.batch_alter_table("requisition") as batch:
        batch.drop_column("requestor_sso_id")
    for table, column in ACTOR_COLUMNS:
        _to_employee_no(table, column)


def downgrade() -> None:
    # The login names are not restored: an employee number in these columns stays one.
    with op.batch_alter_table("requisition") as batch:
        batch.add_column(sa.Column("requestor_sso_id", sa.String(length=100), nullable=False, server_default=""))
    op.drop_index("ix_replenishment_doc_owner_employee_no", table_name="replenishment_doc")
    with op.batch_alter_table("replenishment_doc") as batch:
        batch.alter_column("owner_employee_no", new_column_name="owner_sso_id",
                           existing_type=sa.String(length=100), existing_nullable=False)
    op.create_index("ix_replenishment_doc_owner_sso_id", "replenishment_doc", ["owner_sso_id"])
