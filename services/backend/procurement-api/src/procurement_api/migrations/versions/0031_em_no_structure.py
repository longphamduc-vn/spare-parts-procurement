"""EM No structure: fields derived from the code, the team and its Budget Team.

* ``em_no``: new ``zone``, ``group_line``, ``team`` (Team.id, indexed), ``budget_code``,
  ``budget_name``; ``factory_id``, ``line_hex``, ``status``, ``criticality``, ``notes``, ``extra``
  and ``updated_by`` go. ``factory``, ``zone``, ``group_line``, ``floor`` and ``line`` are derived
  again from the code (rows whose code does not follow the pattern keep their values).
* Line ids lose their "Line " prefix: "Line #201" -> "#201" (``line.id``, ``team.lines``,
  ``em_no.line``).

The decoding is copied from ``em_no_code.py`` on purpose: a migration must not change when the
app code does.

Revision ID: 0031_em_no_structure
Revises: 0030_org_from_ems
Create Date: 2026-12-14
"""

from __future__ import annotations

import re
from collections.abc import Callable

import sqlalchemy as sa
from alembic import op

revision = "0031_em_no_structure"
down_revision = "0030_org_from_ems"
branch_labels = None
depends_on = None

_PATTERN = re.compile(r"[A-Z]{2}[A-Z0-9][A-Z]{3}[0-9][1-9A-F][A-Z0-9]{6}")
_OLD_PREFIX = "Line "

_line = sa.table("line", sa.column("id", sa.String))
_team = sa.table("team", sa.column("id", sa.String), sa.column("lines", sa.JSON))
_em_no = sa.table(
    "em_no", sa.column("em_no", sa.String), sa.column("factory", sa.String), sa.column("zone", sa.String),
    sa.column("group_line", sa.String), sa.column("floor", sa.String), sa.column("line", sa.String),
)


def _decoded(code: str) -> dict[str, str] | None:
    if not _PATTERN.fullmatch(code):
        return None
    return {"factory": code[:2], "zone": code[2], "group_line": code[3:6], "floor": code[6],
            "line": f"#{code[6]}{int(code[7], 16):02d}"}


def _new_id(line_id: str) -> str:
    return line_id[len(_OLD_PREFIX):] if line_id.startswith(_OLD_PREFIX + "#") else line_id


def _old_id(line_id: str) -> str:
    return _OLD_PREFIX + line_id if line_id.startswith("#") else line_id


def _rename_lines(rename: Callable[[str], str]) -> None:
    bind = op.get_bind()
    for (line_id,) in bind.execute(sa.select(_line.c.id)).all():
        if rename(line_id) != line_id:
            bind.execute(_line.update().where(_line.c.id == line_id).values(id=rename(line_id)))
    for team_id, lines in bind.execute(sa.select(_team.c.id, _team.c.lines)).all():
        renamed = [rename(x) for x in lines or []]
        if renamed != (lines or []):
            bind.execute(_team.update().where(_team.c.id == team_id).values(lines=renamed))
    for code, line_id in bind.execute(sa.select(_em_no.c.em_no, _em_no.c.line)).all():
        if rename(line_id) != line_id:
            bind.execute(_em_no.update().where(_em_no.c.em_no == code).values(line=rename(line_id)))


def _derive_em_nos() -> None:
    bind = op.get_bind()
    for (code,) in bind.execute(sa.select(_em_no.c.em_no)).all():
        values = _decoded(code)
        if values is not None:
            bind.execute(_em_no.update().where(_em_no.c.em_no == code).values(**values))


def _text(name: str, length: int, default: str = "") -> sa.Column:  # type: ignore[type-arg]
    return sa.Column(name, sa.String(length=length), nullable=False, server_default=default)


def upgrade() -> None:
    with op.batch_alter_table("em_no") as batch:
        batch.add_column(_text("zone", 10))
        batch.add_column(_text("group_line", 20))
        batch.add_column(_text("team", 50))
        batch.add_column(_text("budget_code", 50))
        batch.add_column(_text("budget_name", 300))
        batch.create_index(batch.f("ix_em_no_team"), ["team"], unique=False)
        for name in ("factory_id", "line_hex", "status", "criticality", "notes", "extra", "updated_by"):
            batch.drop_column(name)
    _rename_lines(_new_id)
    _derive_em_nos()


def downgrade() -> None:
    with op.batch_alter_table("em_no") as batch:
        batch.add_column(_text("factory_id", 20))
        batch.add_column(_text("line_hex", 10))
        batch.add_column(_text("status", 30, "ACTIVE"))
        batch.add_column(_text("criticality", 20, "STANDARD"))
        batch.add_column(_text("notes", 1000))
        batch.add_column(sa.Column("extra", sa.JSON(), nullable=False, server_default="{}"))
        batch.add_column(_text("updated_by", 100))
        batch.drop_index(batch.f("ix_em_no_team"))
        for name in ("budget_name", "budget_code", "team", "group_line", "zone"):
            batch.drop_column(name)
    _rename_lines(_old_id)
