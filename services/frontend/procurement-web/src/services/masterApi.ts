/**
 * Master data on procurement-api (processes, lines, teams, EM Nos): docs/data-grid-plan.md, section 5.
 * Reading: any session. Saving: ADMIN, in batches (rows to add or change, keys to delete; all or
 * nothing). The web types stay camelCase; this file maps them to the API's rows.
 */
import { request } from './procurementApi';
import type { EmNoRecord } from '../types/equipment';
import type { DepartmentConfig, LineConfig, PartConfig, ProcessConfig, UnitConfig } from '../types/masterData';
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

export const masterApi = {
  list: (token: string, kind: MasterKind, signal?: AbortSignal) =>
    request<{ items: ApiRow[] }>(`/api/v1/master/${kind}`, { token, signal }),
  save: (token: string, kind: MasterKind, upserts: ApiRow[], deletes: string[] = []) =>
    request<BatchResult>(`/api/v1/master/${kind}/bulk`, { method: 'POST', token, body: { upserts, deletes } }),
};

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str) : []);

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
});

export const unitFromApi = (r: ApiRow): UnitConfig => ({
  code: str(r.code),
  name: str(r.name),
  part: str(r.part),
  department: str(r.department) || undefined,
  departmentId: str(r.department_id) || undefined,
  leadEmployeeId: str(r.lead_employee_id) || undefined,
  active: r.active !== false,
  note: str(r.note) || undefined,
});
export const unitToApi = (u: UnitConfig): ApiRow => ({
  code: u.code,
  name: u.name,
  part: u.part,
  department: u.department ?? '',
  department_id: u.departmentId ?? '',
  lead_employee_id: u.leadEmployeeId ?? '',
  active: u.active,
  note: u.note ?? '',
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
});

/** EM No: the record id is the EM No itself on the server. */
export const emNoFromApi = (r: ApiRow): EmNoRecord => {
  const extra = (r.extra ?? {}) as Partial<EmNoRecord>;
  return {
    ...extra,
    id: str(r.em_no),
    emNo: str(r.em_no),
    factory: str(r.factory),
    factoryId: str(r.factory_id),
    line: str(r.line),
    lineHex: str(r.line_hex),
    modelProduct: str(r.model_product),
    process: str(r.process),
    machine: str(r.machine),
    unit: str(r.unit),
    assembly: str(r.assembly),
    element: str(r.element),
    maker: str(r.maker) || undefined,
    floor: str(r.floor) || undefined,
    shop: str(r.shop) || undefined,
    status: str(r.status) as EmNoRecord['status'],
    criticality: str(r.criticality) as EmNoRecord['criticality'],
    notes: str(r.notes) || undefined,
  };
};
export const emNoToApi = (e: Omit<EmNoRecord, 'id'> & { id?: string }): ApiRow => {
  const { associatedQCodes, installedCount, lastMaintainedAt } = e;
  return {
    em_no: e.emNo,
    factory: e.factory,
    factory_id: e.factoryId,
    line: e.line,
    line_hex: e.lineHex,
    model_product: e.modelProduct,
    process: e.process,
    machine: e.machine,
    unit: e.unit,
    assembly: e.assembly,
    element: e.element,
    maker: e.maker ?? '',
    floor: e.floor ?? '',
    shop: e.shop ?? '',
    status: e.status,
    criticality: e.criticality,
    notes: e.notes ?? '',
    extra: Object.fromEntries(
      Object.entries({ associatedQCodes, installedCount, lastMaintainedAt }).filter(([, v]) => v !== undefined),
    ),
  };
};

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
