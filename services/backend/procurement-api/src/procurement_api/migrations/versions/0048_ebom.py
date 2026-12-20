"""EBOM registration (docs/plans/ebom-plan.md): part groups, item models and substitute groups as
tables (the substitute groups move out of the replenishment_doc JSON documents), the EBOM of each
process, its required types and the history of every save. equipment.element goes with its data.

Revision ID: 0048_ebom
Revises: 0047_drop_person_category
Create Date: 2026-12-20
"""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op

revision: str = "0048_ebom"
down_revision: str | None = "0047_drop_person_category"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TARGET_LENGTH = "length(target_code) IN (10, 12, 14)"
REASONS = ("INITIAL", "IMPROVEMENT", "MODEL_CHANGE", "REPLACEMENT", "CORRECTION", "REMOVED")
DOC_KIND = "substitute-group"

_docs = sa.table(
    "replenishment_doc",
    sa.column("kind", sa.String), sa.column("id", sa.String), sa.column("team", sa.String),
    sa.column("item_code", sa.String), sa.column("owner_sso_id", sa.String), sa.column("version", sa.Integer),
    sa.column("data", sa.JSON), sa.column("created_by", sa.String), sa.column("updated_by", sa.String),
    sa.column("created_at", sa.DateTime(timezone=True)), sa.column("updated_at", sa.DateTime(timezone=True)),
)
_groups = sa.table(
    "substitute_group",
    sa.column("id", sa.String), sa.column("name", sa.String), sa.column("direction", sa.String),
    sa.column("note", sa.String), sa.column("version", sa.Integer), sa.column("created_by", sa.String),
    sa.column("updated_by", sa.String), sa.column("created_at", sa.DateTime(timezone=True)),
    sa.column("updated_at", sa.DateTime(timezone=True)),
)
_members = sa.table(
    "substitute_member",
    sa.column("item", sa.String), sa.column("group_id", sa.String), sa.column("is_primary", sa.Boolean),
    sa.column("sort_order", sa.Integer),
)


def _text(name: str, size: int) -> "sa.Column[str]":
    return sa.Column(name, sa.String(size), nullable=False, server_default="")


def _stamps() -> "list[sa.Column[Any]]":
    return [sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False)]


def _fk(column: str, table: str, target: str, **kw: Any) -> sa.ForeignKey:
    referred = target.split(".")[0]
    return sa.ForeignKey(target, name=f"fk_{table}_{column}_{referred}", **kw)


def _create_parts() -> None:
    op.create_table(
        "part_group",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("name", sa.String(100), nullable=False),
        _text("note", 1000), _text("updated_by", 100), *_stamps(),
    )
    op.create_index("uq_part_group_name", "part_group", [sa.text("lower(name)")], unique=True)
    op.create_table(
        "item_part",
        sa.Column("item", sa.String(50), _fk("item", "item_part", "item.item"), primary_key=True),
        sa.Column("part_group_id", sa.Integer(), _fk("part_group_id", "item_part", "part_group.id"), nullable=False),
        _text("updated_by", 100), *_stamps(),
    )
    op.create_index("ix_item_part_part_group_id", "item_part", ["part_group_id"])
    op.create_table(
        "item_model",
        sa.Column("item", sa.String(50), _fk("item", "item_model", "item.item"), primary_key=True),
        sa.Column("model_code", sa.String(100), primary_key=True),
    )
    op.create_index("ix_item_model_model_code", "item_model", ["model_code"])
    op.create_table(
        "substitute_group",
        sa.Column("id", sa.String(80), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("direction", sa.String(10), nullable=False),
        _text("note", 1000),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        _text("created_by", 100), _text("updated_by", 100), *_stamps(),
        sa.CheckConstraint("direction IN ('TWO_WAY', 'ONE_WAY')", name="ck_substitute_group_direction"),
    )
    op.create_table(
        "substitute_member",
        sa.Column("item", sa.String(50), primary_key=True),
        sa.Column("group_id", sa.String(80), _fk("group_id", "substitute_member", "substitute_group.id",
                                                ondelete="CASCADE"), nullable=False),
        sa.Column("is_primary", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_substitute_member_group_id", "substitute_member", ["group_id"])
    op.create_index("uq_substitute_member_primary", "substitute_member", ["group_id"], unique=True,
                    sqlite_where=sa.text("is_primary"), postgresql_where=sa.text("is_primary"))


def _create_ebom() -> None:
    op.create_table(
        "ebom_process_item",
        sa.Column("process_code", sa.String(20), _fk("process_code", "ebom_process_item", "process.code"),
                  primary_key=True),
        sa.Column("item", sa.String(50), _fk("item", "ebom_process_item", "item.item"), primary_key=True),
        _text("note", 1000), _text("updated_by", 100), *_stamps(),
    )
    op.create_index("ix_ebom_process_item_item", "ebom_process_item", ["item"])
    op.create_table(
        "ebom_row",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("process_code", sa.String(20), _fk("process_code", "ebom_row", "process.code"), nullable=False),
        sa.Column("target_code", sa.String(14), nullable=False),
        sa.Column("item", sa.String(50), _fk("item", "ebom_row", "item.item"), nullable=False),
        sa.Column("qty", sa.Integer(), nullable=False),
        _text("note", 1000), _text("updated_by", 100), *_stamps(),
        sa.UniqueConstraint("process_code", "target_code", "item", name="uq_ebom_row_key"),
        sa.CheckConstraint(TARGET_LENGTH, name="ck_ebom_row_target_length"),
        sa.CheckConstraint("qty > 0", name="ck_ebom_row_qty_positive"),
    )
    op.create_index("ix_ebom_row_item", "ebom_row", ["item"])
    _create_required_types()


def _create_required_types() -> None:
    op.create_table(
        "ebom_req_type",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("process_code", sa.String(20), _fk("process_code", "ebom_req_type", "process.code"),
                  nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        _text("note", 1000), _text("updated_by", 100), *_stamps(),
    )
    op.create_index("ix_ebom_req_type_process_code", "ebom_req_type", ["process_code"])
    op.create_index("uq_ebom_req_type_name", "ebom_req_type", ["process_code", sa.text("lower(name)")], unique=True)
    owner = {"ondelete": "CASCADE"}
    op.create_table(
        "ebom_req_category",
        sa.Column("req_type_id", sa.Integer(), _fk("req_type_id", "ebom_req_category", "ebom_req_type.id", **owner),
                  primary_key=True),
        sa.Column("catalog_group_id", sa.String(50), primary_key=True),
    )
    op.create_table(
        "ebom_req_part_group",
        sa.Column("req_type_id", sa.Integer(), _fk("req_type_id", "ebom_req_part_group", "ebom_req_type.id", **owner),
                  primary_key=True),
        sa.Column("part_group_id", sa.Integer(), _fk("part_group_id", "ebom_req_part_group", "part_group.id"),
                  primary_key=True),
    )
    op.create_index("ix_ebom_req_part_group_part_group_id", "ebom_req_part_group", ["part_group_id"])
    op.create_table(
        "ebom_req_target",
        sa.Column("req_type_id", sa.Integer(), _fk("req_type_id", "ebom_req_target", "ebom_req_type.id", **owner),
                  primary_key=True),
        sa.Column("target_code", sa.String(14), primary_key=True),
        sa.CheckConstraint(TARGET_LENGTH, name="ck_ebom_req_target_target_length"),
    )


def _create_history() -> None:
    op.create_table(
        "ebom_save",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("changed_by", sa.String(100), nullable=False),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reason", sa.String(20), nullable=False),
        _text("note", 1000),
        sa.Column("undo_of", sa.String(36), _fk("undo_of", "ebom_save", "ebom_save.id"), nullable=True),
        sa.UniqueConstraint("undo_of", name="uq_ebom_save_undo_of"),
        sa.CheckConstraint("reason IN ('" + "', '".join(REASONS) + "')", name="ck_ebom_save_reason"),
    )
    op.create_index("ix_ebom_save_changed_at", "ebom_save", ["changed_at"])
    op.create_table(
        "ebom_change",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("save_id", sa.String(36), _fk("save_id", "ebom_change", "ebom_save.id"), nullable=False),
        _text("process_code", 20),
        sa.Column("entity", sa.String(30), nullable=False),
        sa.Column("entity_key", sa.String(200), nullable=False),
        _text("target_code", 14), _text("item", 50),
        sa.Column("old_value", sa.JSON(), nullable=True),
        sa.Column("new_value", sa.JSON(), nullable=True),
    )
    op.create_index("ix_ebom_change_save_id", "ebom_change", ["save_id"])
    op.create_index("ix_ebom_change_item", "ebom_change", ["item"])
    op.create_index("ix_ebom_change_process_target", "ebom_change", ["process_code", "target_code"])


def _codes(data: dict[str, Any]) -> list[str]:
    out: list[str] = []
    for code in data.get("codes") or []:
        c = str(code).strip().upper()
        if c and c not in out:
            out.append(c)
    return out


def _move_groups_to_tables() -> None:
    """Each substitute-group document becomes a group and its members, in the order of its codes."""
    bind = op.get_bind()
    taken: set[str] = set()
    for doc in bind.execute(sa.select(_docs).where(_docs.c.kind == DOC_KIND).order_by(_docs.c.created_at)):
        data = doc.data or {}
        codes = [c for c in _codes(data) if c not in taken]
        if not codes:
            continue
        taken.update(codes)
        primary = str(data.get("primaryCode") or "").strip().upper()
        primary = primary if primary in codes else codes[0]
        direction = data.get("direction") if data.get("direction") in ("TWO_WAY", "ONE_WAY") else "TWO_WAY"
        bind.execute(_groups.insert().values(
            id=doc.id, name=str(data.get("name") or doc.id)[:200], direction=direction,
            note=str(data.get("note") or "")[:1000], version=doc.version,
            created_by=str(data.get("createdBy") or doc.created_by or "")[:100], updated_by=doc.updated_by or "",
            created_at=doc.created_at, updated_at=doc.updated_at))
        bind.execute(_members.insert(), [
            {"item": c, "group_id": doc.id, "is_primary": c == primary, "sort_order": i} for i, c in enumerate(codes)])
    bind.execute(_docs.delete().where(_docs.c.kind == DOC_KIND))


def _move_groups_back() -> None:
    bind = op.get_bind()
    members: dict[str, list[Any]] = {}
    for m in bind.execute(sa.select(_members).order_by(_members.c.group_id, _members.c.sort_order)):
        members.setdefault(m.group_id, []).append(m)
    for g in bind.execute(sa.select(_groups)):
        codes = [m.item for m in members.get(g.id, [])]
        primary = next((m.item for m in members.get(g.id, []) if m.is_primary), codes[0] if codes else "")
        data = {"name": g.name, "direction": g.direction, "primaryCode": primary, "codes": codes, "note": g.note,
                "createdBy": g.created_by, "updatedAt": g.updated_at.isoformat() if g.updated_at else ""}
        bind.execute(_docs.insert().values(
            kind=DOC_KIND, id=g.id, team="", item_code=primary, owner_sso_id="", version=g.version, data=data,
            created_by="", updated_by=g.updated_by, created_at=g.created_at, updated_at=g.updated_at))


def upgrade() -> None:
    _create_parts()
    _create_ebom()
    _create_history()
    _move_groups_to_tables()
    with op.batch_alter_table("equipment") as batch:
        batch.drop_column("element")


def downgrade() -> None:
    with op.batch_alter_table("equipment") as batch:
        batch.add_column(sa.Column("element", sa.String(300), nullable=False, server_default=""))
    _move_groups_back()
    for table in ("ebom_change", "ebom_save", "ebom_req_target", "ebom_req_part_group", "ebom_req_category",
                  "ebom_req_type", "ebom_row", "ebom_process_item", "substitute_member", "substitute_group",
                  "item_model", "item_part", "part_group"):
        op.drop_table(table)
