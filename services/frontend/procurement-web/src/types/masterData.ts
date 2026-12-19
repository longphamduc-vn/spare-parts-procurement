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

/** Production process (PA, PB, ...) configured in Settings; a team orders its own (Organisation). */
export interface ProcessConfig {
  code: string;
  name: string;
  active: boolean;
  note?: string;
  /** Employee number of who saved it last; signed in only. */
  updatedBy?: string;
  updatedAt?: string;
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
  /** Teams of the machines on the line. */
  teams?: string[];
  active: boolean;
  note?: string;
}
