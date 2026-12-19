"""One person table (design v7): person replaces personnel, app_users and role_change; with
role_level, person_process, person_role_log, contact_function, contact_duty, person_duty and
person_category.

The old rows are not carried over: people are entered again (a new database).

Revision ID: 0044_person
Revises: 0043_role_lec
Create Date: 2026-12-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from procurement_api.models.person import CONTACT_DUTIES, CONTACT_FUNCTIONS, ROLE_LEVELS

revision: str = "0044_person"
down_revision: str | None = "0043_role_lec"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _text(name: str, size: int) -> "sa.Column[str]":
    return sa.Column(name, sa.String(size), nullable=False, server_default="")


def _stamps() -> "list[sa.Column[object]]":
    return [sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False)]


def _catalogs() -> None:
    role_level = op.create_table(
        "role_level",
        sa.Column("code", sa.String(20), primary_key=True),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("rank", sa.Integer(), nullable=False),
        sa.UniqueConstraint("rank", name="uq_role_level_rank"),
    )
    op.bulk_insert(role_level, [{"code": c, "name": n, "rank": r} for c, n, r in ROLE_LEVELS])
    function = op.create_table(
        "contact_function",
        sa.Column("code", sa.String(20), primary_key=True),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.bulk_insert(function, [{"code": c, "name": n, "is_active": True} for c, n in CONTACT_FUNCTIONS])
    duty = op.create_table(
        "contact_duty",
        sa.Column("code", sa.String(20), primary_key=True),
        sa.Column("function_code", sa.String(20),
                  sa.ForeignKey("contact_function.code", name="fk_contact_duty_function_code_contact_function"),
                  nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("has_mail", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.create_index("ix_contact_duty_function_code", "contact_duty", ["function_code"])
    op.bulk_insert(duty, [{"code": c, "function_code": f, "name": n, "has_mail": m, "is_active": True}
                          for c, f, n, m in CONTACT_DUTIES])


def _person() -> None:
    op.create_table(
        "person",
        sa.Column("employee_no", sa.String(50), primary_key=True),
        sa.Column("sso_id", sa.String(100), nullable=True),
        sa.Column("name", sa.String(200), nullable=False),
        _text("email", 200), _text("phone", 100), _text("job_title", 100),
        sa.Column("org_code", sa.String(50), sa.ForeignKey("org.code", name="fk_person_org_code_org"), nullable=True),
        _text("ems_dept_code", 50), _text("ems_user_id", 50), _text("ems_person_id", 50),
        sa.Column("role", sa.String(20), sa.ForeignKey("role_level.code", name="fk_person_role_role_level"),
                  nullable=False, server_default="REQUESTOR"),
        sa.Column("is_lead", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("contact_email", sa.String(500), nullable=True),
        _text("contact_cc", 1000),
        sa.Column("role_granted_by", sa.String(100), nullable=True),
        sa.Column("role_granted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("approval_limit_usd", sa.Numeric(14, 2), nullable=True),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("source", sa.String(20), nullable=False, server_default="MANUAL"),
        sa.Column("ems_synced_at", sa.DateTime(timezone=True), nullable=True),
        _text("note", 1000),
        *_stamps(),
        sa.UniqueConstraint("sso_id", name="uq_person_sso_id"),
    )
    op.create_index("ix_person_org_code", "person", ["org_code"])
    op.create_index("ix_person_role", "person", ["role"])


def _person_children() -> None:
    def owner(table: str) -> "sa.Column[str]":
        return sa.Column("employee_no", sa.String(50),
                         sa.ForeignKey("person.employee_no", name=f"fk_{table}_employee_no_person", ondelete="CASCADE"),
                         primary_key=True)

    op.create_table(
        "person_process", owner("person_process"),
        sa.Column("process_code", sa.String(20),
                  sa.ForeignKey("process.code", name="fk_person_process_process_code_process"), primary_key=True),
        sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index("uq_person_process_default", "person_process", ["employee_no"], unique=True,
                    sqlite_where=sa.text("is_default"))
    op.create_table(
        "person_duty", owner("person_duty"),
        sa.Column("duty_code", sa.String(20),
                  sa.ForeignKey("contact_duty.code", name="fk_person_duty_duty_code_contact_duty"), primary_key=True),
    )
    op.create_table("person_category", owner("person_category"), sa.Column("category_code", sa.String(50), primary_key=True))
    op.create_table(
        "person_role_log",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("employee_no", sa.String(50), nullable=False),
        sa.Column("field", sa.String(10), nullable=False),
        _text("old_value", 20), _text("new_value", 20),
        sa.Column("changed_by", sa.String(100), nullable=False),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_person_role_log_employee_no", "person_role_log", ["employee_no"])


def upgrade() -> None:
    op.drop_table("role_change")
    op.drop_table("app_users")
    op.drop_table("personnel")
    _catalogs()
    _person()
    _person_children()


def _old_tables() -> None:
    op.create_table(
        "personnel",
        sa.Column("employee_no", sa.String(50), primary_key=True),
        sa.Column("sso_id", sa.String(100), nullable=True),
        sa.Column("name", sa.String(200), nullable=False),
        _text("email", 200), _text("phone", 100), _text("title", 100), _text("department", 200),
        _text("department_code", 50), _text("ems_user_id", 50), _text("ems_person_id", 50),
        sa.Column("role", sa.String(20), nullable=False, server_default="ENGINEER"),
        _text("process", 50),
        sa.Column("processes", sa.JSON(), nullable=False, server_default="[]"),
        _text("team", 200), _text("part", 50),
        sa.Column("duties", sa.JSON(), nullable=False, server_default="[]"),
        _text("cc", 1000), _text("notes", 1000),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("source", sa.String(20), nullable=False, server_default="MANUAL"),
        sa.Column("ems_synced_at", sa.DateTime(timezone=True), nullable=True),
        *_stamps(),
    )
    op.create_index("ix_personnel_sso_id", "personnel", ["sso_id"])
    op.create_index("ix_personnel_team", "personnel", ["team"])
    op.create_table(
        "app_users",
        sa.Column("sso_id", sa.String(100), primary_key=True),
        _text("user_id", 50), _text("employee_number", 50), _text("employee_name", 200), _text("department_name", 200),
        sa.Column("role", sa.String(20), nullable=True),
        sa.Column("role_granted_by", sa.String(100), nullable=True),
        sa.Column("role_granted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        *_stamps(),
    )
    op.create_table(
        "role_change",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("sso_id", sa.String(100), nullable=False),
        sa.Column("old_role", sa.String(20), nullable=False),
        sa.Column("new_role", sa.String(20), nullable=False),
        sa.Column("changed_by", sa.String(100), nullable=False),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_role_change_sso_id", "role_change", ["sso_id"])


def downgrade() -> None:
    for table in ("person_role_log", "person_category", "person_duty", "person_process", "person",
                  "contact_duty", "contact_function", "role_level"):
        op.drop_table(table)
    _old_tables()
