"""Equipment (design v7): equipment replaces em_no, production_model holds the models a line makes
for a process; the line table goes (the lines are the values of equipment.line_id). The factory,
shop, group line and floor of a machine are read from its code; its budget is its team's.

The old rows are not carried over: equipment is entered again (a new database).

Revision ID: 0046_equipment
Revises: 0045_drop_contact
Create Date: 2026-12-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0046_equipment"
down_revision: str | None = "0045_drop_contact"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _text(name: str, size: int) -> "sa.Column[str]":
    return sa.Column(name, sa.String(size), nullable=False, server_default="")


def _stamps() -> "list[sa.Column[object]]":
    return [sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False)]


def upgrade() -> None:
    op.drop_table("em_no")
    op.drop_table("line")
    op.create_table(
        "equipment",
        sa.Column("em_no", sa.String(50), primary_key=True),
        sa.Column("line_id", sa.String(50), nullable=True),
        sa.Column("team_code", sa.String(50), sa.ForeignKey("org.code", name="fk_equipment_team_code_org"), nullable=True),
        sa.Column("process_code", sa.String(20),
                  sa.ForeignKey("process.code", name="fk_equipment_process_code_process"), nullable=True),
        _text("machine", 200), _text("unit", 200), _text("assembly", 200), _text("element", 300), _text("maker", 200),
        *_stamps(),
    )
    for column in ("line_id", "team_code", "process_code"):
        op.create_index(f"ix_equipment_{column}", "equipment", [column])
    op.create_table(
        "production_model",
        sa.Column("line_id", sa.String(50), primary_key=True),
        sa.Column("process_code", sa.String(20),
                  sa.ForeignKey("process.code", name="fk_production_model_process_code_process"), primary_key=True),
        sa.Column("model_code", sa.String(100), primary_key=True),
        sa.Column("is_planned", sa.Boolean(), nullable=False, server_default=sa.true()),
        _text("updated_by", 100),
        *_stamps(),
    )
    op.create_index("ix_production_model_model_code", "production_model", ["model_code"])


def downgrade() -> None:
    op.drop_table("production_model")
    op.drop_table("equipment")
    op.create_table(
        "line",
        sa.Column("id", sa.String(50), primary_key=True),
        _text("factory_id", 20), _text("floor", 50),
        sa.Column("processes", sa.JSON(), nullable=False),
        sa.Column("models", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
        _text("note", 1000), _text("updated_by", 100),
        *_stamps(),
    )
    op.create_table(
        "em_no",
        sa.Column("em_no", sa.String(50), primary_key=True),
        _text("factory", 200), _text("group_line", 20), _text("floor", 50), _text("line", 50), _text("shop", 50),
        _text("process", 20), _text("machine", 200), _text("unit", 200), _text("assembly", 200),
        _text("element", 300), _text("maker", 200), _text("team", 50), _text("budget_code", 50),
        _text("budget_name", 300),
        *_stamps(),
    )
    for column in ("line", "process", "team"):
        op.create_index(f"ix_em_no_{column}", "em_no", [column])
