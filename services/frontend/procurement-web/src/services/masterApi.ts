/**
 * Master data on procurement-api (processes, lines, teams, EM Nos): docs/data-grid-plan.md, section 5.
 * Reading: any session. Saving: ADMIN, in batches (rows to add or change, keys to delete; all or
 * nothing). The web types stay camelCase; this file maps them to the API's rows.
 * The organisation can also be replaced from a pasted table (`importOrg`, docs/plans/org-structure-plan.md).
 */
import { ApiError, request } from './procurementApi';
import type { EmNoRecord } from '../types/equipment';
import { decodeEmNo } from '../utils/emNoRule';
import type {
  BudgetTeam,
  DepartmentConfig,
  LineConfig,
  OrgImportResult,
  OrgImportRow,
  OrgInUse,
  OrgRowReport,
  PartConfig,
  ProcessConfig,
  UnitConfig,
} from '../types/masterData';
import type { TeamConfig } from '../types/personnel';

export type MasterKind = 'departments' | 'processes' | 'parts' | 'units' | 'lines' | 'teams' | 'em-nos';

/** A row as procurement-api stores it (snake_case), with its stamp. */
export type ApiRow = Record<string, unknown> & { updated_at?: string | null };

export interface BatchResult {
  created: string[];
  updated: string[];
  deleted: string[];
}

/** One problem of a rejected batch (422 MASTER_DATA_INVALID): the cell to mark. */
export interface MasterError {
  key: string;
  field: string | null;
  code: string;
  message: string;
}

/** Kinds that have a Budget Team. */
export type BudgetKind = 'teams' | 'parts' | 'units';

export interface BudgetChange {
  budget_code: string;
  budget_name: string;
}

/**
 * A refused organisation import (dry_run=false): 422 ORG_IMPORT_INVALID lists the rows with errors
 * (`rows`), 409 ORG_IMPORT_IN_USE the entries that would disappear while still used (`inUse`).
 * Still an ApiError, so code that shows ApiErrors shows it too.
 */
export class OrgImportError extends ApiError {
  readonly rows: OrgRowReport[];
  readonly inUse: OrgInUse[];

  constructor(err: ApiError) {
    super(err.status, err.code, err.detail, err.network, err.body);
    this.name = 'OrgImportError';
    this.rows = Array.isArray(err.body.rows) ? (err.body.rows as OrgRowReport[]) : [];
    this.inUse = Array.isArray(err.body.in_use) ? (err.body.in_use as OrgInUse[]) : [];
  }
}

const ORG_IMPORT_REFUSALS = new Set(['ORG_IMPORT_INVALID', 'ORG_IMPORT_IN_USE']);

async function importOrg(token: string, rows: OrgImportRow[], { dryRun }: { dryRun: boolean }): Promise<OrgImportResult> {
  try {
    return await request<OrgImportResult>(`/api/v1/master/org/import?dry_run=${dryRun}`, {
      method: 'POST',
      token,
      body: { rows },
    });
  } catch (err) {
    if (err instanceof ApiError && ORG_IMPORT_REFUSALS.has(err.code)) throw new OrgImportError(err);
    throw err;
  }
}

export const masterApi = {
  list: (token: string, kind: MasterKind, signal?: AbortSignal) =>
    request<{ items: ApiRow[] }>(`/api/v1/master/${kind}`, { token, signal }),
  save: (token: string, kind: MasterKind, upserts: ApiRow[], deletes: string[] = []) =>
    request<BatchResult>(`/api/v1/master/${kind}/bulk`, { method: 'POST', token, body: { upserts, deletes } }),
  /**
   * Preview (`dryRun: true`) or replace (`false`) the organisation with the pasted rows. Needs
   * master.org.import (LEC, super admins). A refused replace throws OrgImportError.
   */
  importOrg,
  /** Change the Budget Team of one team, part or unit (master.budget.edit, ADMIN); returns the stored row. */
  setBudget: (token: string, kind: BudgetKind, key: string, change: BudgetChange) =>
    request<ApiRow>(`/api/v1/master/${kind}/${encodeURIComponent(key)}/budget`, { method: 'PUT', token, body: change }),
};

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str) : []);

/** Budget Team as read; `emsBudgetCode` is read only. */
const budgetFromApi = (r: ApiRow): BudgetTeam => ({
  budgetCode: str(r.budget_code) || undefined,
  budgetName: str(r.budget_name) || undefined,
  emsBudgetCode: str(r.ems_budget_code) || undefined,
});
/** null keeps the stored Budget Team: only ADMIN may change it, and others send the rows back. */
const budgetToApi = (b: BudgetTeam): ApiRow => ({
  budget_code: b.budgetCode ?? null,
  budget_name: b.budgetName ?? null,
});

export const departmentFromApi = (r: ApiRow): DepartmentConfig => ({
  code: str(r.code),
  name: str(r.name),
  kind: str(r.kind) === 'SUPPORT' ? 'SUPPORT' : 'TECH',
  active: r.active !== false,
  note: str(r.note) || undefined,
});
export const departmentToApi = (d: DepartmentConfig): ApiRow => ({
  code: d.code,
  name: d.name,
  kind: d.kind,
  active: d.active,
  note: d.note ?? '',
});

export const processFromApi = (r: ApiRow): ProcessConfig => ({
  code: str(r.code),
  name: str(r.name),
  sortOrder: Number(r.sort_order ?? 0),
  active: r.active !== false,
  note: str(r.note) || undefined,
});
export const processToApi = (p: ProcessConfig): ApiRow => ({
  code: p.code,
  name: p.name,
  sort_order: p.sortOrder,
  active: p.active,
  note: p.note ?? '',
});

export const partFromApi = (r: ApiRow): PartConfig => ({
  code: str(r.code),
  name: str(r.name),
  department: str(r.department) || undefined,
  departmentId: str(r.department_id) || undefined,
  team: str(r.team) || undefined,
  processes: list(r.processes),
  leadEmployeeId: str(r.lead_employee_id) || undefined,
  active: r.active !== false,
  note: str(r.note) || undefined,
  ...budgetFromApi(r),
});
export const partToApi = (p: PartConfig): ApiRow => ({
  code: p.code,
  name: p.name,
  department: p.department ?? '',
  department_id: p.departmentId ?? '',
  team: p.team ?? '',
  processes: p.processes,
  lead_employee_id: p.leadEmployeeId ?? '',
  active: p.active,
  note: p.note ?? '',
  ...budgetToApi(p),
});

export const unitFromApi = (r: ApiRow): UnitConfig => ({
  code: str(r.code),
  name: str(r.name),
  part: str(r.part),
  processes: list(r.processes),
  department: str(r.department) || undefined,
  departmentId: str(r.department_id) || undefined,
  leadEmployeeId: str(r.lead_employee_id) || undefined,
  active: r.active !== false,
  note: str(r.note) || undefined,
  ...budgetFromApi(r),
});
export const unitToApi = (u: UnitConfig): ApiRow => ({
  code: u.code,
  name: u.name,
  part: u.part,
  processes: u.processes ?? [],
  department: u.department ?? '',
  department_id: u.departmentId ?? '',
  lead_employee_id: u.leadEmployeeId ?? '',
  active: u.active,
  note: u.note ?? '',
  ...budgetToApi(u),
});

export const lineFromApi = (r: ApiRow): LineConfig => ({
  id: str(r.id),
  factoryId: str(r.factory_id),
  floor: str(r.floor) || undefined,
  processes: list(r.processes),
  active: r.active !== false,
  note: str(r.note) || undefined,
});
export const lineToApi = (l: LineConfig): ApiRow => ({
  id: l.id,
  factory_id: l.factoryId,
  floor: l.floor ?? '',
  processes: l.processes,
  active: l.active,
  note: l.note ?? '',
});

export const teamFromApi = (r: ApiRow): TeamConfig => ({
  id: str(r.id),
  name: str(r.name),
  code: str(r.code),
  leadName: str(r.lead_name),
  leadEmployeeId: str(r.lead_employee_id),
  assignedProcesses: list(r.processes),
  assignedLines: list(r.lines),
  location: str(r.location),
  active: r.active !== false,
  department: str(r.department) || undefined,
  departmentCode: str(r.department_code) || undefined,
  deptCode: str(r.dept_code) || undefined,
  ...budgetFromApi(r),
});
export const teamToApi = (t: TeamConfig): ApiRow => ({
  id: t.id,
  code: t.code,
  name: t.name,
  lead_name: t.leadName,
  lead_employee_id: t.leadEmployeeId,
  processes: t.assignedProcesses,
  lines: t.assignedLines,
  location: t.location,
  active: t.active,
  department: t.department ?? '',
  department_code: t.departmentCode ?? '',
  dept_code: t.deptCode ?? '',
  ...budgetToApi(t),
});

/**
 * EM No: the record id is the EM No itself on the server. factory, zone, group line, floor and line
 * are read from the code by the server; a row without them (saved while signed out) is decoded here.
 */
export const emNoFromApi = (r: ApiRow): EmNoRecord => {
  const emNo = str(r.em_no);
  const parts = decodeEmNo(emNo);
  return {
    id: emNo,
    emNo,
    factory: str(r.factory) || parts?.factory || '',
    zone: str(r.zone) || parts?.zone || '',
    groupLine: str(r.group_line) || parts?.groupLine || '',
    floor: str(r.floor) || parts?.floor || '',
    line: str(r.line) || parts?.line || '',
    shop: str(r.shop) || undefined,
    modelProduct: str(r.model_product),
    process: str(r.process),
    machine: str(r.machine),
    unit: str(r.unit),
    assembly: str(r.assembly),
    element: str(r.element),
    maker: str(r.maker) || undefined,
    team: str(r.team),
    budgetCode: str(r.budget_code) || undefined,
    budgetName: str(r.budget_name) || undefined,
  };
};
/**
 * The fields the server stores as sent; the ones read from the code are left out. Budget Team:
 * null (not touched) keeps the stored one, or takes the new team's when the team changes; "" is
 * the team's (anyone may send it); another value needs master.budget.edit. Callers leave
 * budgetCode undefined unless the user changed it.
 */
export const emNoToApi = (e: Omit<EmNoRecord, 'id'> & { id?: string }): ApiRow => ({
  em_no: e.emNo,
  shop: e.shop ?? '',
  process: e.process,
  model_product: e.modelProduct,
  machine: e.machine,
  unit: e.unit,
  assembly: e.assembly,
  element: e.element,
  maker: e.maker ?? '',
  team: e.team,
  ...budgetToApi(e),
});

/** Key of a row of each kind (the server's primary key). */
export const rowKey: Record<MasterKind, (r: ApiRow) => string> = {
  departments: (r) => str(r.code),
  processes: (r) => str(r.code),
  parts: (r) => str(r.code),
  units: (r) => str(r.code),
  lines: (r) => str(r.id),
  teams: (r) => str(r.id),
  'em-nos': (r) => str(r.em_no),
};

/** A department of the EMS list (Settings > Organisation): a part ("… Part") or a unit ("… Unit …"). */
export interface EmsDepartment {
  department_code: string;
  name: string;
  department_id: string;
  /** Budget department: for a unit, usually its part. */
  budget_code: string;
  budget_name: string;
  enabled_flag: string;
  hr_enabled_flag: string;
}

export const departmentsApi = {
  /**
   * Search the EMS department list through ops-workflow by name and/or code (3+ characters;
   * up to a minute). The budget department (parent part) of each unit found comes too.
   */
  search: (token: string, search: { department?: string; departmentCode?: string }) =>
    request<{ departments: EmsDepartment[] }>('/api/v1/master/departments/ems/search', {
      method: 'POST',
      token,
      body: { department: search.department ?? '', department_code: search.departmentCode ?? '' },
    }),
};
