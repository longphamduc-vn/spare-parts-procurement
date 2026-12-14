"""Reading a pasted organisation (docs/plans/org-structure-plan.md, section 3).

One row per Unit and Process: Department, Team, Part, Unit (names as in the EMS department list),
Process (typed) and Budget Team. A row with only Department and Team is a support team.

* Names must match EMS exactly (only the spaces around a cell are dropped; inner spaces and case
  count); otherwise the row has an error. A Department not in EMS is skipped with a warning: its
  team is kept without a department.
* EMS gives no Part -> Team or Team -> Department link: those come from the row. EMS does give a
  parent: the budget department of an entry, unless that is itself. A unit whose EMS parent is
  neither its part nor its team (or a part whose EMS parent is not its team) gets a warning.
* Budget Team: a unit stores the pasted value; a team or part starts with its EMS budget
  department. A Budget Team that differs from the EMS one is a warning.

EMS is read only through ``OpsflowDirectory.search_departments``, each distinct name once. This
module builds the plan; ``org_import_apply`` compares it with the database and writes it.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass, field

from procurement_api.directory import EmsDepartment

MAX_PROCESS_CODE = 20

#: Search of the EMS department list by name (``OpsflowDirectory.search_departments``).
Search = Callable[[str], Awaitable[list[EmsDepartment]]]


@dataclass(frozen=True)
class OrgRow:
    department: str = ""
    team: str = ""
    part: str = ""
    unit: str = ""
    process: str = ""
    budget_team: str = ""


@dataclass(frozen=True)
class Issue:
    code: str
    field: str | None
    message: str


@dataclass
class RowReport:
    #: 1-based row number in the paste.
    row: int
    errors: list[Issue] = field(default_factory=list)
    warnings: list[Issue] = field(default_factory=list)


@dataclass
class Entry:
    """One department, team, part or unit as it will be stored."""

    code: str
    name: str
    department_id: str = ""
    #: Code of the parent in the pasted tree (department of a team, team of a part, part of a unit).
    parent: str = ""
    #: EMS parent: the budget department, unless that is the entry itself.
    ems_parent: str = ""
    ems_budget_code: str = ""
    ems_budget_name: str = ""
    budget_code: str = ""
    budget_name: str = ""
    processes: list[str] = field(default_factory=list)
    #: The Budget Team comes from the paste (units), not from EMS.
    budget_pasted: bool = False
    #: Row where the entry was first placed (for messages).
    row: int = 0


@dataclass
class Plan:
    departments: dict[str, Entry] = field(default_factory=dict)
    teams: dict[str, Entry] = field(default_factory=dict)
    parts: dict[str, Entry] = field(default_factory=dict)
    units: dict[str, Entry] = field(default_factory=dict)
    rows: list[RowReport] = field(default_factory=list)

    @property
    def has_errors(self) -> bool:
        return any(r.errors for r in self.rows)

    @property
    def processes(self) -> list[str]:
        return list(dict.fromkeys(p for u in self.units.values() for p in u.processes))


def cell(value: str | None) -> str:
    """A pasted cell: spaces around it dropped, inner spaces and case kept."""
    return (value or "").strip()


def clean_rows(rows: Iterable[OrgRow]) -> list[OrgRow]:
    return [OrgRow(*(cell(getattr(r, f)) for f in OrgRow.__dataclass_fields__)) for r in rows]


def names_to_look_up(rows: Iterable[OrgRow]) -> list[str]:
    """Every distinct name of the rows, in order of appearance."""
    names = (n for r in rows for n in (r.department, r.team, r.part, r.unit, r.budget_team))
    return list(dict.fromkeys(n for n in names if n))


async def look_up(names: Iterable[str], search: Search) -> dict[str, list[EmsDepartment]]:
    """EMS entries whose name is exactly each name (a search finds names containing it)."""
    found: dict[str, list[EmsDepartment]] = {}
    for name in names:
        found[name] = [d for d in await search(name) if d.name == name]
    return found


def build_plan(rows: list[OrgRow], found: dict[str, list[EmsDepartment]]) -> Plan:
    """The organisation the rows describe, with an error / warning report per row."""
    plan = Plan()
    for number, row in enumerate(rows, start=1):
        if any((row.department, row.team, row.part, row.unit, row.process, row.budget_team)):
            plan.rows.append(_RowReader(plan, found, RowReport(number)).read(row))
    return plan


class _RowReader:
    """Places the entries of one row in the plan."""

    def __init__(self, plan: Plan, found: dict[str, list[EmsDepartment]], report: RowReport) -> None:
        self.plan, self.found, self.report = plan, found, report

    def error(self, code: str, fld: str | None, message: str) -> None:
        self.report.errors.append(Issue(code, fld, message))

    def warn(self, code: str, fld: str | None, message: str) -> None:
        self.report.warnings.append(Issue(code, fld, message))

    def read(self, row: OrgRow) -> RowReport:
        self._check_shape(row)
        dept = self._department(row.department)
        team = self._match(row.team, "team")
        part = self._match(row.part, "part") if row.part else None
        unit = self._match(row.unit, "unit") if row.unit else None
        budget = self._budget_team(row.budget_team)
        if len(row.process) > MAX_PROCESS_CODE:
            self.error("PROCESS_TOO_LONG", "process", f"Process code: at most {MAX_PROCESS_CODE} characters.")
        if self.report.errors or team is None:
            return self.report
        self._check_parents(team, part, unit)
        self._check_budget(row.budget_team, unit or part or team)
        if self.report.errors:
            return self.report
        self._place(self.plan.departments, dept, "", "department")
        self._place(self.plan.teams, team, dept.department_code if dept else "", "team")
        if part:
            self._place(self.plan.parts, part, team.department_code, "part")
        if part and unit:
            self._place_unit(unit, part.department_code, row, budget)
        return self.report

    def _check_shape(self, row: OrgRow) -> None:
        if not row.team:
            self.error("TEAM_REQUIRED", "team", "Team is required.")
        if row.unit and not row.part:
            self.error("UNIT_WITHOUT_PART", "part", "A unit needs its part.")
        if row.process and not row.unit:
            self.error("PROCESS_WITHOUT_UNIT", "unit", "A process belongs to a unit.")

    def _match(self, name: str, fld: str) -> EmsDepartment | None:
        if not name:
            return None
        matches = {d.department_code: d for d in self.found.get(name, [])}
        if not matches:
            self.error("NOT_IN_EMS", fld, f"'{name}' is not in the EMS department list (exact name).")
            return None
        if len(matches) > 1:
            self.error("AMBIGUOUS", fld, f"'{name}' is more than one EMS department: {', '.join(matches)}.")
            return None
        return next(iter(matches.values()))

    def _department(self, name: str) -> EmsDepartment | None:
        if not name:
            return None
        matches = {d.department_code: d for d in self.found.get(name, [])}
        if len(matches) != 1:
            self.warn("DEPARTMENT_SKIPPED", "department",
                      f"Department '{name}' is not in EMS: the team is kept without a department.")
            return None
        return next(iter(matches.values()))

    def _budget_team(self, name: str) -> EmsDepartment | None:
        if not name:
            return None
        matches = {d.department_code: d for d in self.found.get(name, [])}
        if len(matches) != 1:
            self.warn("BUDGET_NOT_IN_EMS", "budget_team", f"Budget Team '{name}' is not in EMS.")
            return None
        return next(iter(matches.values()))

    def _check_parents(self, team: EmsDepartment, part: EmsDepartment | None,
                       unit: EmsDepartment | None) -> None:
        if unit and part:
            parent = ems_parent(unit)
            if parent and parent not in (part.department_code, team.department_code):
                self.warn("EMS_PARENT_DIFFERS", "unit",
                          f"In EMS, unit '{unit.name}' belongs to {parent} ({unit.budget_name}).")
        if part:
            parent = ems_parent(part)
            if parent and parent != team.department_code:
                self.warn("EMS_PARENT_DIFFERS", "part",
                          f"In EMS, part '{part.name}' belongs to {parent} ({part.budget_name}).")

    def _check_budget(self, budget_team: str, leaf: EmsDepartment) -> None:
        if budget_team and budget_team != leaf.budget_name:
            self.warn("BUDGET_DIFFERS", "budget_team",
                      f"Budget Team '{budget_team}' differs from the EMS budget department "
                      f"'{leaf.budget_name or '-'}' of '{leaf.name}'.")

    def _place(self, kind: dict[str, Entry], ems: EmsDepartment | None, parent: str, what: str) -> Entry | None:
        if ems is None:
            return None
        entry = kind.get(ems.department_code)
        if entry is None:
            entry = kind[ems.department_code] = _entry(ems, parent, self.report.row)
        elif entry.parent != parent:
            self.error("CONFLICTING_PARENT", what,
                       f"{what.capitalize()} '{ems.name}' is under '{entry.parent or '-'}' in row {entry.row} "
                       f"and under '{parent or '-'}' here.")
        return entry

    def _place_unit(self, ems: EmsDepartment, part: str, row: OrgRow, budget: EmsDepartment | None) -> None:
        entry = self._place(self.plan.units, ems, part, "unit")
        if entry is None or self.report.errors:
            return
        code = budget.department_code if budget else ""
        if row.budget_team and not entry.budget_pasted:
            entry.budget_code, entry.budget_name, entry.budget_pasted = code, row.budget_team, True
        elif row.budget_team and entry.budget_name != row.budget_team:
            self.error("CONFLICTING_BUDGET", "budget_team",
                       f"Unit '{ems.name}' has another Budget Team ('{entry.budget_name}') in an earlier row.")
            return
        process = row.process.upper()
        if process and process not in entry.processes:
            entry.processes.append(process)


def ems_parent(ems: EmsDepartment) -> str:
    """The parent EMS gives: the budget department, unless that is the entry itself."""
    return "" if ems.budget_code == ems.department_code else ems.budget_code


def _entry(ems: EmsDepartment, parent: str, row: int) -> Entry:
    return Entry(code=ems.department_code, name=ems.name, department_id=ems.department_id, parent=parent,
                 ems_parent=ems_parent(ems), ems_budget_code=ems.budget_code, ems_budget_name=ems.budget_name,
                 budget_code=ems.budget_code, budget_name=ems.budget_name, row=row)
