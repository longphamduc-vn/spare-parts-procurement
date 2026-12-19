"""The LEC role code is LEC (design v7), no longer APPROVER.

Revision ID: 0043_role_lec
Revises: 0042_process_v7
Create Date: 2026-12-19
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0043_role_lec"
down_revision: str | None = "0042_process_v7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _rename(old: str, new: str) -> None:
    op.execute(f"UPDATE app_users SET role = '{new}' WHERE role = '{old}'")
    op.execute(f"UPDATE role_change SET old_role = '{new}' WHERE old_role = '{old}'")
    op.execute(f"UPDATE role_change SET new_role = '{new}' WHERE new_role = '{old}'")


def upgrade() -> None:
    _rename("APPROVER", "LEC")


def downgrade() -> None:
    _rename("LEC", "APPROVER")
