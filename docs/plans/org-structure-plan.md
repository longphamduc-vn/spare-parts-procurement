# Organisation structure from EMS (Department › Team › Part › Unit › Process)

Built on 2026-12-14 (migration `0030_org_from_ems`, pasted import), then replaced by the
organisation tree: one table of nodes, plant to unit (`models/org.py`, `org_tree.py`, `org_save.py`,
`/api/v1/org`, migration `0039_org_tree`). The old list endpoints are read from the tree
(`org_compat.py`). Code comments cite this file for the decisions below, which still hold.

## 1. Decisions of the user
- Department, Team, Part and Unit are entries of the EMS department list, read through
  `OpsflowDirectory.search_departments` (workflow `department-directory-search`), never EMS directly.
  Names must match EMS exactly (no trimming of inner spaces, no case folding).
- EMS gives no Part → Team or Team → Department link. The EMS parent of an entry is its budget
  department, unless that is itself.
- A department not in EMS is skipped: its team is kept without a department.
- Processes: in the first version they belonged to the unit and the levels above were derived; on
  the tree a team picks its processes from the catalogue, a part or unit picks among its parent's.
- Budget Team is stored on the team, part and unit (on the tree: the node whose budget it spends,
  itself or an ancestor). It starts as the EMS budget department; only ADMIN changes it
  (`master.budget.edit`). When it differs from EMS, the screen warns.
- A support team has no part, unit or process.
- People: an Engineer has a list of processes (may be empty) and one current process from it.

## 2. Data model of the first version (migration 0030)
`team`, `part` and `unit` took the EMS department code as `code` and got `budget_code`,
`budget_name` and `ems_budget_code`; `unit.processes` held the typed processes, `part.processes` and
`team.processes` were derived; `personnel.process` became the list `processes`. Migration 0039 moved
all of it into the tree.
