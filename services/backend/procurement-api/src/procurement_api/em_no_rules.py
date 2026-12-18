"""Rules of an EM No batch that read other tables (``master_data.apply_batch`` loads them).

* Budget Team: an EM No left without one (``""``) takes its team's (``OrgTree.budget_of``); left out (None) it keeps the
  stored one while the team stays, else it takes the team's. Any other value needs
  ``master.budget.edit``.
* The line of the EM No (derived from the code) must run its process.
* Scope of ``master.emno.edit``: an Engineer changes the EM Nos of their team, an LEC those of the
  teams of their department (the new team and the stored one).
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping

from procurement_api.models import EmNo

Row = dict[str, object]
#: ``(key, field, code, message)``: one problem of a row.
AddError = Callable[[str, str | None, str, str], None]

BUDGET_FIELDS = ("budget_code", "budget_name")
PROCESS_NOT_ON_LINE = "PROCESS_NOT_ON_LINE"
OUT_OF_SCOPE = "OUT_OF_SCOPE"
#: Budget fields of each team (``budget_code``, ``budget_name``), by team code.
TeamBudgets = Mapping[str, Mapping[str, str]]


def _team_budget(team: Mapping[str, str] | None, fld: str) -> str:
    return team.get(fld, "") if team is not None else ""


def fill_budget(rows: Mapping[str, Row], existing: Mapping[str, EmNo], teams: TeamBudgets) -> None:
    """Fill the Budget Team fields left empty or out (see the module docstring)."""
    for key, row in rows.items():
        team, stored = teams.get(str(row["team"])), existing.get(key)
        keeps = stored is not None and stored.team == row["team"]
        for fld in BUDGET_FIELDS:
            if fld not in row:
                row[fld] = getattr(stored, fld) if keeps else _team_budget(team, fld)
            elif row[fld] == "":
                row[fld] = _team_budget(team, fld)


def budget_changes(rows: Mapping[str, Row], existing: Mapping[str, EmNo],
                   teams: TeamBudgets) -> list[str]:
    """Keys whose Budget Team is neither their team's nor the stored one."""
    changed: list[str] = []
    for key, row in rows.items():
        team, stored = teams.get(str(row["team"])), existing.get(key)
        for fld in BUDGET_FIELDS:
            allowed = {_team_budget(team, fld)}
            if stored is not None:
                allowed.add(getattr(stored, fld))
            if row[fld] not in allowed and key not in changed:
                changed.append(key)
    return changed


def check_process_on_line(rows: Mapping[str, Row], line_processes: Mapping[str, list[str]],
                          add: AddError) -> None:
    """The line must run the process; an unknown line is reported by the reference check."""
    for key, row in rows.items():
        line, process = str(row["line"]), str(row["process"])
        if process and line in line_processes and process not in line_processes[line]:
            add(key, "process", PROCESS_NOT_ON_LINE, f"Line {line} does not run process {process}.")


def check_scope(rows: Mapping[str, Row], existing: Mapping[str, EmNo], deletes: Iterable[str],
                reach: frozenset[str], add: AddError) -> None:
    """Only EM Nos of the teams in ``reach``, before and after the change."""
    for key, row in rows.items():
        if row["team"] and row["team"] not in reach:
            add(key, "team", OUT_OF_SCOPE, f"Team {row['team']} is outside what you may change.")
    for key in [*rows, *deletes]:
        obj = existing.get(key)
        if obj is not None and obj.team not in reach:
            add(key, None, OUT_OF_SCOPE, f"EM No {key} belongs to team {obj.team or '-'}, outside what you may "
                                         "change.")
