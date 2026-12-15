"""Master Code and Purchaser contacts in their own table, as People: ``contact``.

They were one JSON setting (``app_config`` key ``sourcing-contacts``); its people are copied over
and the setting goes.

Revision ID: 0035_contacts
Revises: 0034_line_models
Create Date: 2026-12-15
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

import sqlalchemy as sa
from alembic import op

revision = "0035_contacts"
down_revision = "0034_line_models"
branch_labels = None
depends_on = None

KEY = "sourcing-contacts"
ROLES = ("MASTER_CODE", "PURCHASER")


def _stored(bind: sa.Connection) -> dict[str, Any]:
    row = bind.execute(sa.text("SELECT value FROM app_config WHERE key = :k"), {"k": KEY}).first()
    if row is None:
        return {}
    value = json.loads(row[0]) if isinstance(row[0], str) else row[0]
    return value if isinstance(value, dict) else {}


def _rows(stored: dict[str, Any]) -> list[dict[str, Any]]:
    now = datetime.now(UTC)
    rows: dict[tuple[str, str], dict[str, Any]] = {}
    for role in ROLES:
        for c in stored.get(role) or []:
            no = str(c.get("employeeId") or "").strip().upper()
            if no:
                rows[(role, no)] = {
                    "role": role, "employee_no": no, "name": str(c.get("name") or ""), "email": str(c.get("email") or ""),
                    "cc": str(c.get("cc") or ""), "scope": json.dumps(list(c.get("scope") or [])), "active": bool(c.get("active", True)),
                    "ems_person_id": str(c.get("emsPersonId") or ""), "updated_by": "", "created_at": now, "updated_at": now,
                }
    return list(rows.values())


def upgrade() -> None:
    op.create_table(
        "contact",
        sa.Column("role", sa.String(20), primary_key=True),
        sa.Column("employee_no", sa.String(50), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("email", sa.String(500), nullable=False),
        sa.Column("cc", sa.String(1000), nullable=False, server_default=""),
        sa.Column("scope", sa.JSON(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("ems_person_id", sa.String(50), nullable=False, server_default=""),
        sa.Column("updated_by", sa.String(100), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    bind = op.get_bind()
    rows = _rows(_stored(bind))
    if rows:
        bind.execute(sa.text(
            "INSERT INTO contact (role, employee_no, name, email, cc, scope, active, ems_person_id, updated_by, created_at, updated_at) "
            "VALUES (:role, :employee_no, :name, :email, :cc, :scope, :active, :ems_person_id, :updated_by, :created_at, :updated_at)"), rows)
    bind.execute(sa.text("DELETE FROM app_config WHERE key = :k"), {"k": KEY})


def downgrade() -> None:
    bind = op.get_bind()
    stored: dict[str, list[dict[str, Any]]] = {role: [] for role in ROLES}
    for r in bind.execute(sa.text("SELECT role, employee_no, name, email, cc, scope, active, ems_person_id FROM contact")).mappings():
        scope = json.loads(r["scope"]) if isinstance(r["scope"], str) else r["scope"]
        stored.setdefault(r["role"], []).append({
            "employeeId": r["employee_no"], "name": r["name"], "email": r["email"], "cc": r["cc"] or None, "scope": scope,
            "active": bool(r["active"]), "emsPersonId": r["ems_person_id"] or None,
        })
    now = datetime.now(UTC)
    bind.execute(sa.text("INSERT INTO app_config (key, value, version, updated_by, created_at, updated_at) VALUES (:k, :v, 1, '', :t, :t)"),
                 {"k": KEY, "v": json.dumps(stored), "t": now})
    op.drop_table("contact")
