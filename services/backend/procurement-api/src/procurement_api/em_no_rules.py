"""Rules of an equipment (EM No) batch that read other tables (``master_data.apply_batch``).

Scope of ``master.emno.edit``: an Engineer changes the machines of their team, an LEC those of the
teams of their department (the new team and the stored one). The budget of a machine is its team's
(design v7), so it is not set here.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping

from procurement_api.models import Equipment

Row = dict[str, object]
#: ``(key, field, code, message)``: one problem of a row.
AddError = Callable[[str, str | None, str, str], None]

OUT_OF_SCOPE = "OUT_OF_SCOPE"


def check_scope(rows: Mapping[str, Row], existing: Mapping[str, Equipment], deletes: Iterable[str],
                reach: frozenset[str], add: AddError) -> None:
    """Only machines of the teams in ``reach``, before and after the change."""
    for key, row in rows.items():
        if row["team_code"] and row["team_code"] not in reach:
            add(key, "team_code", OUT_OF_SCOPE, f"Team {row['team_code']} is outside what you may change.")
    for key in [*rows, *deletes]:
        obj = existing.get(key)
        if obj is not None and obj.team_code not in reach:
            add(key, None, OUT_OF_SCOPE, f"EM No {key} belongs to team {obj.team_code or '-'}, outside what you may "
                                         "change.")
