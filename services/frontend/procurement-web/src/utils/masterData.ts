import type { EmNoRecord } from '../types/equipment';
import type { LineConfig, ProcessConfig } from '../types/masterData';
import type { TeamConfig } from '../types/personnel';

/**
 * Master data set up in Settings and how it links together:
 *   line  -> runs processes
 *   team  -> handles processes and lines
 *   EM No -> sits on one line, in one process (no EBOM yet: an EM No is only an equipment number)
 * Purchase lines pick team -> process -> lines -> EM No from these lists.
 */
export interface MasterData {
  processes: readonly ProcessConfig[];
  lines: readonly LineConfig[];
  teams: readonly TeamConfig[];
  emNos: readonly EmNoRecord[];
}

export const DEFAULT_PROCESSES: ProcessConfig[] = [
  { code: 'PA', name: 'Process A', sortOrder: 1, active: true },
  { code: 'PB', name: 'Process B', sortOrder: 2, active: true },
  { code: 'PC', name: 'Process C', sortOrder: 3, active: true },
  { code: 'PD', name: 'Process D', sortOrder: 4, active: true },
  { code: 'PE', name: 'Process E', sortOrder: 5, active: true },
  { code: 'PF', name: 'Process F', sortOrder: 6, active: true },
];

/** Earlier default names, replaced by the current ones in saved settings (names a user typed are kept). */
const OLD_PROCESS_NAMES: Record<string, string[]> = {
  PA: ['Process A attach'],
  PB: ['Process B bonding'],
  PE: ['Process E bonding'],
  PF: ['Process F bonding'],
};

export function migrateProcessNames(list: readonly ProcessConfig[]): ProcessConfig[] {
  return list.map((p) => {
    const current = DEFAULT_PROCESSES.find((d) => d.code === p.code);
    return current && OLD_PROCESS_NAMES[p.code]?.includes(p.name) ? { ...p, name: current.name } : p;
  });
}

/**
 * Process value for a purchase that is not tied to one process ("any process").
 * It matches every line and EM No of the team; requestors may choose it besides their own process.
 */
export const ANY_PROCESS = 'ANY';
export const isAnyProcess = (p?: string): boolean => p === ANY_PROCESS;

/** "PA (Process A)", as shown in pickers and the header. */
export const processLabel = (p: Pick<ProcessConfig, 'code' | 'name'>) => (p.name && p.name !== p.code ? `${p.code} (${p.name})` : p.code);

import { decodeEmNo, lineFromEmNo } from './emNoRule';

export const EM_NO_PATTERN = /^[A-Z0-9]{14}$/;

export const normalizeEmNo = (v: string) => v.trim().toUpperCase();

export function sortProcesses<T extends ProcessConfig>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
}

export function indexEmNos(records: readonly EmNoRecord[]): Map<string, EmNoRecord> {
  const map = new Map<string, EmNoRecord>();
  for (const r of records) map.set(normalizeEmNo(r.emNo), r);
  return map;
}

/** Active processes the team handles, in sort order. Unknown team or empty assignment: all active. */
export function teamProcesses(master: MasterData, teamId?: string): ProcessConfig[] {
  const active = sortProcesses(master.processes.filter((p) => p.active));
  const team = teamId ? master.teams.find((t) => t.id === teamId) : undefined;
  if (!team || !team.assignedProcesses.length) return active;
  return active.filter((p) => team.assignedProcesses.includes(p.code));
}

/** Active lines of the team that run the process (both filters are optional). */
export function teamLines(master: MasterData, teamId?: string, process?: string): LineConfig[] {
  const team = teamId ? master.teams.find((t) => t.id === teamId) : undefined;
  return master.lines.filter(
    (l) =>
      l.active &&
      (!team || !team.assignedLines.length || team.assignedLines.includes(l.id)) &&
      (!process || isAnyProcess(process) || l.processes.includes(process)),
  );
}

/** EM Nos on the given process and lines (empty filters match all). */
export function emNoOptions(records: readonly EmNoRecord[], filter: { process?: string; lines?: readonly string[] }): EmNoRecord[] {
  return records.filter(
    (r) =>
      (!filter.process || isAnyProcess(filter.process) || r.process === filter.process) &&
      (!filter.lines?.length || filter.lines.includes(r.line)),
  );
}

/** Machine, unit and assembly chosen on a purchase line; each level narrows the next. */
export interface EquipmentChoice {
  machine?: string;
  unit?: string;
  assembly?: string;
}

const distinct = (values: (string | undefined)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))].sort((a, b) => a.localeCompare(b));

/** Machines, units of the chosen machine and assemblies of the chosen unit among the EM Nos. */
export function equipmentOptions(records: readonly EmNoRecord[], choice: EquipmentChoice): { machines: string[]; units: string[]; assemblies: string[] } {
  const ofMachine = choice.machine ? records.filter((r) => r.machine === choice.machine) : [];
  const ofUnit = choice.unit ? ofMachine.filter((r) => r.unit === choice.unit) : [];
  return {
    machines: distinct(records.map((r) => r.machine)),
    units: distinct(ofMachine.map((r) => r.unit)),
    assemblies: distinct(ofUnit.map((r) => r.assembly)),
  };
}

/**
 * EM Nos with the chosen machine / unit / assembly, first line first (in the order the
 * lines were selected). A part is often used on several machines and the requisition
 * cannot list them all, so it records the first one.
 */
export function matchingEquipment(records: readonly EmNoRecord[], choice: EquipmentChoice, lines: readonly string[] = []): EmNoRecord[] {
  if (!choice.machine) return [];
  const rank = (line: string) => {
    const i = lines.indexOf(line);
    return i < 0 ? lines.length : i;
  };
  return records
    .filter((r) => r.machine === choice.machine && (!choice.unit || r.unit === choice.unit) && (!choice.assembly || r.assembly === choice.assembly))
    .sort((a, b) => rank(a.line) - rank(b.line) || a.emNo.localeCompare(b.emNo));
}

export interface LinkScope {
  team?: string;
  processStep?: string;
  lines?: readonly string[];
  emNo?: string;
}

export type LinkField = 'team' | 'processStep' | 'lines' | 'emNo';

/** Ways a purchase line disagrees with the master data, with the field to fix. */
export function linkProblems(
  scope: LinkScope,
  master: MasterData,
  emIndex: ReadonlyMap<string, EmNoRecord>,
): { field: LinkField; message: string }[] {
  const out: { field: LinkField; message: string }[] = [];
  const team = scope.team ? master.teams.find((t) => t.id === scope.team) : undefined;
  if (scope.team && !team) out.push({ field: 'team', message: `Team ${scope.team} is not in Settings` });
  else if (team && !team.active) out.push({ field: 'team', message: `${team.name} is inactive` });
  // "Any process" is not checked against the process list or the lines' processes.
  const process = scope.processStep && !isAnyProcess(scope.processStep) ? scope.processStep : undefined;
  if (process) {
    const cfg = master.processes.find((p) => p.code === process);
    if (!cfg) out.push({ field: 'processStep', message: `Process ${process} is not in Settings` });
    else if (!cfg.active) out.push({ field: 'processStep', message: `Process ${process} is inactive` });
    if (team && team.assignedProcesses.length && !team.assignedProcesses.includes(process)) {
      out.push({ field: 'processStep', message: `${team.name} does not handle ${process}` });
    }
  }
  for (const lineId of scope.lines ?? []) {
    const line = master.lines.find((l) => l.id === lineId);
    if (!line) {
      out.push({ field: 'lines', message: `${lineId} is not in Settings` });
      continue;
    }
    if (!line.active) out.push({ field: 'lines', message: `${lineId} is inactive` });
    if (team && team.assignedLines.length && !team.assignedLines.includes(lineId)) out.push({ field: 'lines', message: `${lineId} is not a line of ${team.name}` });
    if (process && !line.processes.includes(process)) out.push({ field: 'lines', message: `${lineId} does not run ${process}` });
  }
  const emNo = scope.emNo ? normalizeEmNo(scope.emNo) : '';
  if (emNo) {
    const rec = emIndex.get(emNo);
    if (!rec) {
      out.push({ field: 'emNo', message: `EM No ${emNo} is not in the EM No master` });
    } else {
      if (process && rec.process !== process) out.push({ field: 'emNo', message: `EM No ${emNo} is on ${rec.process}, not ${process}` });
      if (scope.lines?.length && !scope.lines.includes(rec.line)) out.push({ field: 'emNo', message: `EM No ${emNo} is on ${rec.line}, not a selected line` });
    }
  }
  return out;
}

/** Messages of linkProblems. */
export function linkIssues(scope: LinkScope, master: MasterData, emIndex: ReadonlyMap<string, EmNoRecord>): string[] {
  return linkProblems(scope, master, emIndex).map((p) => p.message);
}

export interface MasterUsage {
  /** process code -> number of lines / teams / EM Nos using it */
  process: Map<string, { lines: number; teams: number; emNos: number }>;
  /** line id -> number of teams / EM Nos using it */
  line: Map<string, { teams: number; emNos: number }>;
}

export function masterUsage(master: MasterData): MasterUsage {
  const process = new Map<string, { lines: number; teams: number; emNos: number }>();
  const line = new Map<string, { teams: number; emNos: number }>();
  const p = (code: string) => {
    if (!process.has(code)) process.set(code, { lines: 0, teams: 0, emNos: 0 });
    return process.get(code)!;
  };
  const l = (id: string) => {
    if (!line.has(id)) line.set(id, { teams: 0, emNos: 0 });
    return line.get(id)!;
  };
  for (const x of master.lines) x.processes.forEach((c) => p(c).lines++);
  for (const t of master.teams) {
    t.assignedProcesses.forEach((c) => p(c).teams++);
    t.assignedLines.forEach((id) => l(id).teams++);
  }
  for (const r of master.emNos) {
    p(r.process).emNos++;
    l(r.line).emNos++;
  }
  return { process, line };
}

export interface IntegrityIssue {
  area: 'LINE' | 'TEAM' | 'EM_NO' | 'PART' | 'UNIT' | 'PERSON';
  /** Id of the record with the problem (line id, team id or EM No). */
  ref: string;
  message: string;
}

/** Broken links between the master tables, e.g. a team pointing at a deleted line. */
export function masterIntegrity(master: MasterData): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const processCodes = new Set(master.processes.map((p) => p.code));
  const lineById = new Map(master.lines.map((l) => [l.id, l]));
  for (const l of master.lines) {
    const unknown = l.processes.filter((c) => !processCodes.has(c));
    if (unknown.length) issues.push({ area: 'LINE', ref: l.id, message: `${l.id} runs unknown process ${unknown.join(', ')}` });
  }
  for (const t of master.teams) {
    const up = t.assignedProcesses.filter((c) => !processCodes.has(c));
    if (up.length) issues.push({ area: 'TEAM', ref: t.id, message: `${t.name} handles unknown process ${up.join(', ')}` });
    const ul = t.assignedLines.filter((id) => !lineById.has(id));
    if (ul.length) issues.push({ area: 'TEAM', ref: t.id, message: `${t.name} has unknown line ${ul.join(', ')}` });
  }
  const seen = new Set<string>();
  for (const r of master.emNos) {
    const em = normalizeEmNo(r.emNo);
    if (seen.has(em)) issues.push({ area: 'EM_NO', ref: em, message: `EM No ${em} is listed twice` });
    seen.add(em);
    const line = lineById.get(r.line);
    if (!line) issues.push({ area: 'EM_NO', ref: em, message: `EM No ${em} is on unknown line ${r.line}` });
    if (!processCodes.has(r.process)) issues.push({ area: 'EM_NO', ref: em, message: `EM No ${em} has unknown process ${r.process}` });
    else if (line && !line.processes.includes(r.process)) {
      issues.push({ area: 'EM_NO', ref: em, message: `EM No ${em}: ${r.line} does not run ${r.process}` });
    }
  }
  return issues;
}

/** Errors that stop an EM No record from being saved. */
export function validateEmNo(
  rec: Pick<EmNoRecord, 'emNo' | 'line' | 'process' | 'machine'>,
  master: Pick<MasterData, 'processes' | 'lines'>,
  existing: ReadonlyMap<string, EmNoRecord>,
  editingId?: string,
): string[] {
  const errors: string[] = [];
  const em = normalizeEmNo(rec.emNo);
  if (!EM_NO_PATTERN.test(em)) errors.push('EM No must be 14 letters or digits');
  const byRule = lineFromEmNo(em);
  if (byRule && rec.line && byRule !== rec.line) errors.push(`EM No ${em} is on ${byRule} by its line code (characters 7-8), not ${rec.line}`);
  const dup = existing.get(em);
  if (dup && dup.id !== editingId) errors.push(`EM No ${em} already exists`);
  const line = master.lines.find((l) => l.id === rec.line);
  if (!line) errors.push(`Line "${rec.line}" is not in Settings > Lines`);
  if (!master.processes.some((p) => p.code === rec.process)) errors.push(`Process "${rec.process}" is not in Settings > Processes`);
  else if (line && !line.processes.includes(rec.process)) errors.push(`${rec.line} does not run ${rec.process}`);
  if (!rec.machine.trim()) errors.push('Machine is required');
  return errors;
}

export const EM_NO_COLUMNS = ['em_no', 'line', 'process', 'machine', 'unit', 'assembly', 'element', 'maker', 'status', 'note'] as const;

export interface EmNoImportRow {
  row: number;
  record: Omit<EmNoRecord, 'id'>;
  /** Existing record with the same EM No: the import updates it. */
  existingId?: string;
  errors: string[];
}

const STATUSES = ['ACTIVE', 'MAINTENANCE_REQUIRED', 'DOWN_ALERT', 'STANDBY'] as const;

/**
 * Read pasted / CSV rows into EM No records. The header row names the columns
 * (EM_NO_COLUMNS, case-insensitive); line and process must exist in Settings.
 */
export function previewEmNoImport(table: string[][], master: Pick<MasterData, 'processes' | 'lines'>, existing: ReadonlyMap<string, EmNoRecord>): {
  rows: EmNoImportRow[];
  missingColumns: string[];
} {
  const [header = [], ...body] = table;
  const col = new Map(header.map((h, i) => [h.trim().toLowerCase().replace(/\s+/g, '_'), i]));
  // The line may be left out: it comes from the EM No (see utils/emNoRule.ts).
  const required = ['em_no', 'process', 'machine'];
  const missingColumns = required.filter((c) => !col.has(c));
  if (missingColumns.length) return { rows: [], missingColumns };
  const seen = new Set<string>();
  const rows: EmNoImportRow[] = [];
  body.forEach((cells, i) => {
    if (cells.every((c) => !c.trim())) return;
    const get = (c: string) => (col.has(c) ? (cells[col.get(c)!] ?? '').trim() : '');
    const emNo = normalizeEmNo(get('em_no'));
    const prev = existing.get(emNo);
    const lineId = get('line') || lineFromEmNo(emNo) || '';
    const rawStatus = get('status').toUpperCase();
    const status = (STATUSES as readonly string[]).includes(rawStatus) ? (rawStatus as EmNoRecord['status']) : prev?.status ?? 'ACTIVE';
    const record: Omit<EmNoRecord, 'id'> = {
      ...(prev ?? {
        factory: 'FA - Plant One',
        factoryId: 'FA',
        lineHex: '',
        modelProduct: '',
        criticality: 'STANDARD',
      }),
      emNo,
      line: lineId,
      lineHex: decodeEmNo(emNo)?.lineHex ?? prev?.lineHex ?? '',
      process: get('process').toUpperCase(),
      machine: get('machine'),
      unit: get('unit') || prev?.unit || '',
      assembly: get('assembly') || prev?.assembly || '',
      element: get('element') || prev?.element || '',
      maker: get('maker') || prev?.maker,
      status,
      notes: get('note') || prev?.notes,
    } as Omit<EmNoRecord, 'id'>;
    const errors = validateEmNo(record, master, existing, prev?.id);
    if (rawStatus && !(STATUSES as readonly string[]).includes(rawStatus)) errors.push(`status must be one of ${STATUSES.join(', ')}`);
    if (seen.has(emNo)) errors.push('EM No repeated in this file');
    seen.add(emNo);
    rows.push({ row: i + 2, record, existingId: prev?.id, errors });
  });
  return { rows, missingColumns };
}
