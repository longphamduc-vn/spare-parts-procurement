/**
 * The organisation as one tree (Department › Team › Part › Unit), built from the stored master
 * data or from an import preview, so the table, the tree view and the import preview read the same
 * shape. Filters, counts and the CSV export work on it.
 */
import type { DepartmentConfig, OrgImportResult, OrgPartPreview, OrgTeamPreview, PartConfig, UnitConfig } from '../../../types/masterData';
import type { TeamConfig } from '../../../types/personnel';

export type OrgKind = 'department' | 'team' | 'part' | 'unit';
/** The kinds that are edited in the drawer (they carry a Budget Team). */
export type OrgEntryKind = Exclude<OrgKind, 'department'>;

export interface OrgNode {
  kind: OrgKind;
  /** Key the entry is stored under: department code, team id, part or unit code. */
  key: string;
  name: string;
  code: string;
  /** EMS department name; '' when the entry is not from the EMS department list. */
  emsName: string;
  processes: readonly string[];
  budgetCode: string;
  budgetName: string;
  emsBudgetCode: string;
  emsBudgetName: string;
  children: OrgNode[];
}

/** One entry of the flat table, with the name of the entry above it. */
export interface OrgRow {
  id: string;
  node: OrgNode;
  parent: string;
}

export type OrgChip = 'all' | 'team' | 'part' | 'unit' | 'notInEms' | 'budgetDiffers';
export const ORG_CHIPS: readonly OrgChip[] = ['all', 'team', 'part', 'unit', 'notInEms', 'budgetDiffers'];

export const nodeId = (kind: OrgKind, key: string): string => `${kind}:${key}`;

const node = (kind: OrgKind, fields: Partial<OrgNode> & { key: string; name: string }): OrgNode => ({
  kind,
  code: '',
  emsName: '',
  processes: [],
  budgetCode: '',
  budgetName: '',
  emsBudgetCode: '',
  emsBudgetName: '',
  children: [],
  ...fields,
});

const budgetOf = (b: { budgetCode?: string; budgetName?: string; emsBudgetCode?: string }) => ({
  budgetCode: b.budgetCode ?? '',
  budgetName: b.budgetName ?? '',
  emsBudgetCode: b.emsBudgetCode ?? '',
});

export interface StoredOrg {
  departments: readonly DepartmentConfig[];
  teams: readonly TeamConfig[];
  parts: readonly PartConfig[];
  units: readonly UnitConfig[];
}

/** The stored organisation; entries whose parent is unknown are placed at the top level. */
export function orgTreeFromMaster({ departments, teams, parts, units }: StoredOrg): OrgNode[] {
  const unitNode = (u: UnitConfig) =>
    node('unit', { key: u.code, name: u.name, code: u.code, emsName: u.department ?? '', processes: u.processes ?? [], ...budgetOf(u) });
  const partNode = (p: PartConfig) =>
    node('part', {
      key: p.code, name: p.name, code: p.code, emsName: p.department ?? '', processes: p.processes, ...budgetOf(p),
      children: units.filter((u) => u.part === p.code).map(unitNode),
    });
  const teamNode = (t: TeamConfig) =>
    node('team', {
      key: t.id, name: t.name, code: t.code, emsName: t.department ?? '', processes: t.assignedProcesses, ...budgetOf(t),
      children: parts.filter((p) => p.team === t.id).map(partNode),
    });
  const deptCodes = new Set(departments.map((d) => d.code));
  const teamIds = new Set(teams.map((t) => t.id));
  const partCodes = new Set(parts.map((p) => p.code));
  return [
    ...departments.map((d) =>
      node('department', { key: d.code, name: d.name, code: d.code, emsName: d.name, children: teams.filter((t) => t.deptCode === d.code).map(teamNode) }),
    ),
    ...teams.filter((t) => !t.deptCode || !deptCodes.has(t.deptCode)).map(teamNode),
    ...parts.filter((p) => !p.team || !teamIds.has(p.team)).map(partNode),
    ...units.filter((u) => !partCodes.has(u.part)).map(unitNode),
  ];
}

const previewBudget = (b: { budget_code: string; budget_name: string; ems_budget_code: string; ems_budget_name: string }) => ({
  budgetCode: b.budget_code,
  budgetName: b.budget_name,
  emsBudgetCode: b.ems_budget_code,
  emsBudgetName: b.ems_budget_name,
});

const previewPart = (p: OrgPartPreview): OrgNode =>
  node('part', {
    key: p.code, name: p.name, code: p.code, emsName: p.name, ...previewBudget(p),
    processes: [...new Set(p.units.flatMap((u) => u.processes))],
    children: p.units.map((u) => node('unit', { key: u.code, name: u.name, code: u.code, emsName: u.name, processes: u.processes, ...previewBudget(u) })),
  });

const previewTeam = (t: OrgTeamPreview): OrgNode =>
  node('team', { key: t.id, name: t.name, code: t.code, emsName: t.name, ...previewBudget(t), children: t.parts.map(previewPart) });

/** The organisation an import would store. */
export function orgTreeFromPreview(result: OrgImportResult): OrgNode[] {
  return [
    ...result.departments.map((d) => node('department', { key: d.code, name: d.name, code: d.code, emsName: d.name, children: d.teams.map(previewTeam) })),
    ...result.teams_without_department.map(previewTeam),
  ];
}

/** Teams, parts and units in tree order (departments only give the parent name). */
export function entryRows(nodes: readonly OrgNode[], parent = ''): OrgRow[] {
  return nodes.flatMap((n) => [
    ...(n.kind === 'department' ? [] : [{ id: nodeId(n.kind, n.key), node: n, parent }]),
    ...entryRows(n.children, n.name),
  ]);
}

export const budgetDiffers = (n: OrgNode): boolean => !!n.budgetCode && !!n.emsBudgetCode && n.budgetCode !== n.emsBudgetCode;
export const notInEms = (n: OrgNode): boolean => n.kind !== 'department' && !n.emsName;

export function matchesChip(n: OrgNode, chip: OrgChip): boolean {
  if (chip === 'all') return true;
  if (chip === 'notInEms') return notInEms(n);
  if (chip === 'budgetDiffers') return budgetDiffers(n);
  return n.kind === chip;
}

export function matchesFind(n: OrgNode, find: string): boolean {
  const q = find.trim().toLowerCase();
  if (!q) return true;
  return [n.name, n.code, n.emsName, n.budgetName, n.budgetCode, ...n.processes].some((v) => v.toLowerCase().includes(q));
}

/** The nodes that pass, with the entries above them (so the tree keeps its shape). */
export function filterTree(nodes: readonly OrgNode[], keep: (n: OrgNode) => boolean): OrgNode[] {
  return nodes.flatMap((n) => {
    const children = filterTree(n.children, keep);
    return keep(n) || children.length ? [{ ...n, children }] : [];
  });
}

export function chipCounts(rows: readonly OrgRow[]): Record<OrgChip, number> {
  const out = Object.fromEntries(ORG_CHIPS.map((c) => [c, 0])) as Record<OrgChip, number>;
  for (const r of rows) for (const c of ORG_CHIPS) if (matchesChip(r.node, c)) out[c] += 1;
  return out;
}

/** The CSV of some rows, under the given (translated) column titles. */
export function orgCsvRows(rows: readonly OrgRow[], headers: readonly string[], kindLabel: (k: OrgKind) => string): string[][] {
  return [
    [...headers],
    ...rows.map(({ node: n, parent }) => [
      kindLabel(n.kind), n.name, n.code, parent, n.emsName, n.processes.join(' '), n.budgetCode, n.budgetName, n.emsBudgetCode,
    ]),
  ];
}
