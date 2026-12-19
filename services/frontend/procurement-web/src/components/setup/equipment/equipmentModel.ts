import type { EmNoRecord } from '../../../types/equipment';
import type { Scope } from '../ScopeFilter';
import type { LineConfig, ProcessConfig } from '../../../types/masterData';
import type { TeamConfig } from '../../../types/personnel';
import { EM_NO_COLUMNS, emNoCsvRow, normalizeEmNo, type IntegrityIssue } from '../../../utils/masterData';
import { emNoBudget, type EmNoBudget } from './EmNoUi';

export const EQUIPMENT_CHIPS = ['all', 'broken', 'noTeam'] as const;
export type EquipmentChip = (typeof EQUIPMENT_CHIPS)[number];

/** One EM No as the page shows it. */
export interface EquipmentRow {
  id: string;
  record: EmNoRecord;
  /** Name of its team; empty when the team is not set or not known. */
  teamName: string;
  budget: EmNoBudget;
  /** Broken links (master integrity), as text. */
  issues: string[];
  /** Models made on its line. */
  models: readonly string[];
}

export function equipmentRows(
  emNos: readonly EmNoRecord[], teams: readonly TeamConfig[], integrity: readonly IntegrityIssue[], lines: readonly LineConfig[] = [],
): EquipmentRow[] {
  const issues = new Map<string, string[]>();
  for (const i of integrity) if (i.area === 'EM_NO') issues.set(i.ref, [...(issues.get(i.ref) ?? []), i.message]);
  const teamName = new Map(teams.map((x) => [x.id, x.name]));
  const models = new Map(lines.map((l) => [l.id, l.models ?? []]));
  return emNos.map((record) => ({
    id: record.id,
    record,
    teamName: teamName.get(record.team) ?? '',
    budget: emNoBudget(record, teams),
    issues: issues.get(normalizeEmNo(record.emNo)) ?? [],
    models: models.get(record.line) ?? [],
  }));
}

export function matchesFind(row: EquipmentRow, find: string): boolean {
  const q = find.trim().toLowerCase();
  if (!q) return true;
  const { record: r, budget } = row;
  return [r.emNo, r.line, r.process, ...row.models, r.machine, r.unit, r.assembly, r.element, r.team, row.teamName, budget.code, budget.name]
    .some((v) => v?.toLowerCase().includes(q));
}

/** An EM No of the team and process picked ('' is any). */
export const matchesScope = (row: EquipmentRow, scope: Scope): boolean =>
  (!scope.team || row.record.team === scope.team) && (!scope.process || row.record.process === scope.process);

export function matchesChip(row: EquipmentRow, chip: EquipmentChip): boolean {
  if (chip === 'broken') return row.issues.length > 0;
  if (chip === 'noTeam') return !row.teamName;
  return true;
}

export function chipCounts(rows: readonly EquipmentRow[]): Record<EquipmentChip, number> {
  const counts = { all: 0, broken: 0, noTeam: 0 };
  for (const r of rows) for (const chip of EQUIPMENT_CHIPS) if (matchesChip(r, chip)) counts[chip] += 1;
  return counts;
}

export interface ProcessNode {
  code: string;
  name: string;
  /** False when the line does not run it (its EM Nos are broken links). */
  onLine: boolean;
  rows: EquipmentRow[];
}

export interface LineNode {
  id: string;
  /** Left out when the EM Nos name a line that is not set up. */
  line?: LineConfig;
  processes: ProcessNode[];
  count: number;
}

interface TreeInput {
  lines: readonly LineConfig[];
  processes: readonly ProcessConfig[];
  rows: readonly EquipmentRow[];
  /** Keep lines and processes without EM Nos (nothing is filtered). */
  showEmpty: boolean;
}

/** Line › Process › EM No; EM Nos on a line that is not set up come last, under their line id. */
export function equipmentTree({ lines, processes, rows, showEmpty }: TreeInput): LineNode[] {
  const byLine = new Map<string, Map<string, EquipmentRow[]>>();
  for (const r of rows) {
    const line = r.record.line || '—';
    const procs = byLine.get(line) ?? new Map<string, EquipmentRow[]>();
    procs.set(r.record.process, [...(procs.get(r.record.process) ?? []), r]);
    byLine.set(line, procs);
  }
  const processName = new Map(processes.map((p) => [p.code, p.name]));
  const node = (id: string, line?: LineConfig): LineNode => {
    const procs = byLine.get(id) ?? new Map<string, EquipmentRow[]>();
    const codes = [...new Set([...(line?.processes ?? []), ...procs.keys()])];
    const children = codes
      .map((code) => ({ code, name: processName.get(code) ?? '', onLine: !!line?.processes.includes(code), rows: procs.get(code) ?? [] }))
      .filter((p) => showEmpty || p.rows.length > 0);
    return { id, line, processes: children, count: children.reduce((n, p) => n + p.rows.length, 0) };
  };
  const known = [...lines].sort((a, b) => a.id.localeCompare(b.id)).map((l) => node(l.id, l));
  const unknown = [...byLine.keys()].filter((id) => !lines.some((l) => l.id === id)).sort().map((id) => node(id));
  return [...known, ...unknown].filter((n) => showEmpty || n.count > 0);
}

/** The export in the import's columns, so a file goes back in as it is. */
const EM_NO_EXPORT_HEADER: Record<(typeof EM_NO_COLUMNS)[number], string> = {
  em_no: 'EM No', factory: 'Factory', shop: 'Shop', group_line: 'Group Line', floor: 'Floor', line: 'Line',
  process: 'Process', machine: 'Machine', unit: 'Unit', assembly: 'Assembly', element: 'Element', maker: 'Maker', team: 'Team',
};

export const equipmentCsvRows = (rows: readonly EquipmentRow[]): string[][] => [
  EM_NO_COLUMNS.map((c) => EM_NO_EXPORT_HEADER[c]),
  ...rows.map((r) => emNoCsvRow(r.record)),
];
