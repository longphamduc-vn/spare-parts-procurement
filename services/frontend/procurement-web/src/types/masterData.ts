/**
 * A department of the company (docs/plans/permissions-plan.md): TECH (Tech Team 1, 2, ...: teams,
 * parts, processes and its own LEC) or SUPPORT (Purchase Team, Cost Team, ...). ADMIN keeps them.
 */
export interface DepartmentConfig {
  code: string;
  name: string;
  kind: 'TECH' | 'SUPPORT';
  active: boolean;
  note?: string;
}

/** Production process (PA, PB, ...) configured in Settings. */
export interface ProcessConfig {
  code: string;
  name: string;
  sortOrder: number;
  active: boolean;
  note?: string;
}

/**
 * Budget Team of a team, part or unit (docs/plans/org-structure-plan.md). It starts as the EMS
 * budget department; only ADMIN changes it (`master.budget.edit`). Left out: the stored value is kept.
 */
export interface BudgetTeam {
  /** EMS department code of the Budget Team. */
  budgetCode?: string;
  budgetName?: string;
  /** Budget department last read from EMS (read only): a different `budgetCode` is shown as a warning. */
  emsBudgetCode?: string;
}

/** A part of a team (as in EMS: Team > Part > Unit). */
export interface PartConfig extends BudgetTeam {
  /** EMS department code (e.g. 62763), or a code typed in. */
  code: string;
  /** Short name used in the app. */
  name: string;
  /** Full EMS department name. */
  department?: string;
  departmentId?: string;
  /** Id of the team the part belongs to. */
  team?: string;
  /** Derived on the server from its units' processes: read only. */
  processes: string[];
  /** Leader of the department (employee number). */
  leadEmployeeId?: string;
  active: boolean;
  note?: string;
}

/** A unit of a part (EMS: Team > Part > Unit), e.g. "PE/PF B1". */
export interface UnitConfig extends BudgetTeam {
  /** EMS department code, or a code typed in. */
  code: string;
  /** Short name used in the app. */
  name: string;
  /** Code of its part. */
  part: string;
  /** Process codes of the unit; the part's and team's processes are derived from these. */
  processes?: string[];
  department?: string;
  departmentId?: string;
  /** Leader of the department (employee number). */
  leadEmployeeId?: string;
  active: boolean;
  note?: string;
}

/** Production line configured in Settings, with the processes it runs. */
export interface LineConfig {
  /** Line id as used everywhere else, e.g. "Line #201". */
  id: string;
  factoryId: string;
  floor?: string;
  /** Process codes run on this line. */
  processes: string[];
  /** Models (products) made on the line; a line makes several. */
  models?: string[];
  active: boolean;
  note?: string;
}

/*
 * Organisation import (POST /api/v1/master/org/import): the pasted table replaces the stored
 * Department > Team > Part > Unit > Process tree. These are the API's shapes (snake_case).
 */

/** One pasted row: names exactly as in the EMS department list, the process typed. */
export interface OrgImportRow {
  department: string;
  team: string;
  part: string;
  unit: string;
  process: string;
  budget_team: string;
}

/** A row problem that blocks the import. */
export type OrgRowErrorCode =
  | 'TEAM_REQUIRED'
  | 'UNIT_WITHOUT_PART'
  | 'PROCESS_WITHOUT_UNIT'
  | 'PROCESS_TOO_LONG'
  | 'NOT_IN_EMS'
  | 'AMBIGUOUS'
  | 'CONFLICTING_PARENT'
  | 'CONFLICTING_BUDGET';

/** A row note that does not block the import. */
export type OrgRowWarningCode = 'DEPARTMENT_SKIPPED' | 'BUDGET_DIFFERS' | 'BUDGET_NOT_IN_EMS' | 'EMS_PARENT_DIFFERS';

export interface OrgRowIssue<C extends string = OrgRowErrorCode | OrgRowWarningCode> {
  code: C;
  /** Column of the row (`department`, `team`, `part`, `unit`, `process`, `budget_team`). */
  field: keyof OrgImportRow | null;
  /** English text from the server. */
  message: string;
}

export interface OrgRowReport {
  /** 1-based row number in the paste. */
  row: number;
  errors: OrgRowIssue<OrgRowErrorCode>[];
  warnings: OrgRowIssue<OrgRowWarningCode>[];
}

/** Budget Team of an entry of the preview, beside the EMS budget department. */
export interface OrgBudgetPreview {
  budget_code: string;
  budget_name: string;
  ems_budget_code: string;
  ems_budget_name: string;
}

export interface OrgUnitPreview extends OrgBudgetPreview {
  code: string;
  name: string;
  /** Parent EMS gives (its budget department unless that is itself); "" when none. */
  ems_parent: string;
  processes: string[];
}

export interface OrgPartPreview extends OrgBudgetPreview {
  code: string;
  name: string;
  ems_parent: string;
  units: OrgUnitPreview[];
}

export interface OrgTeamPreview extends OrgBudgetPreview {
  /** EMS department code. */
  code: string;
  /** Id the team is stored under (an existing team keeps its id). */
  id: string;
  name: string;
  parts: OrgPartPreview[];
}

export interface OrgDepartmentPreview {
  code: string;
  name: string;
  teams: OrgTeamPreview[];
}

export type OrgChangeKind = 'departments' | 'teams' | 'parts' | 'units' | 'processes';

/** Keys of one kind that the import adds, changes or removes. */
export interface OrgKindChanges {
  added: string[];
  changed: string[];
  removed: string[];
}

/** An entry the import would remove while it is still used: it blocks the import. */
export interface OrgInUse {
  kind: string;
  key: string;
  name: string;
  /** What uses it, as English text from the server. */
  used_by: string[];
}

/** Preview (dry run) or result of an organisation import. */
export interface OrgImportResult {
  dry_run: boolean;
  /** true when the organisation was replaced. */
  applied: boolean;
  departments: OrgDepartmentPreview[];
  /** Teams whose department is not in EMS (or was left empty). */
  teams_without_department: OrgTeamPreview[];
  rows: OrgRowReport[];
  changes: Record<OrgChangeKind, OrgKindChanges>;
  /** Totals of `changes`. */
  counts: { added: number; changed: number; removed: number };
  in_use: OrgInUse[];
}
