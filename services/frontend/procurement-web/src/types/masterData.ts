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

/** Production line configured in Settings, with the processes it runs. */
/** A part of a team (as in EMS: Team > Part > Unit). */
export interface PartConfig {
  /** EMS department code (e.g. 62763), or a code typed in. */
  code: string;
  /** Short name used in the app. */
  name: string;
  /** Full EMS department name. */
  department?: string;
  departmentId?: string;
  /** Id of the team the part belongs to. */
  team?: string;
  processes: string[];
  /** Leader of the department (employee number). */
  leadEmployeeId?: string;
  active: boolean;
  note?: string;
}

/** A unit of a part (EMS: Team > Part > Unit), e.g. "PE/PF B1". */
export interface UnitConfig {
  /** EMS department code, or a code typed in. */
  code: string;
  /** Short name used in the app. */
  name: string;
  /** Code of its part. */
  part: string;
  department?: string;
  departmentId?: string;
  /** Leader of the department (employee number). */
  leadEmployeeId?: string;
  active: boolean;
  note?: string;
}

export interface LineConfig {
  /** Line id as used everywhere else, e.g. "Line #201". */
  id: string;
  factoryId: string;
  floor?: string;
  /** Process codes run on this line. */
  processes: string[];
  active: boolean;
  note?: string;
}
