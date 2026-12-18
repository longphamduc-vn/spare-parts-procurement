/**
 * Import of the organisation from Excel or a pasted table, in the layout of the export. The rows
 * become unsaved changes on screen (new nodes, or stored ones changed); Save sends them, and the
 * server checks the whole tree. Columns the export derives (department, team, budget spent,
 * updated) are read past.
 */
import { ORG_LEVELS, type OrgLevel } from '../../../services/orgApi';
import { translator } from '../../../i18n/translate';
import { parseDelimited } from '../../../utils/csv';
import { newNode, type Draft, type DraftNode } from './orgDraft';

export const IMPORT_COLUMNS = ['level', 'code', 'parent', 'emsCode', 'budget', 'processes', 'active', 'note'] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

export type ImportProblem = 'CODE_REQUIRED' | 'LEVEL_UNKNOWN' | 'PARENT_REQUIRED' | 'PARENT_UNKNOWN' | 'DUPLICATE' | 'ACTIVE_UNKNOWN';

export interface ImportRow {
  line: number;
  code: string;
  level: OrgLevel | null;
  parent: string;
  emsCode: string;
  budget: string;
  processes: string[];
  /** null: the column is left out, the stored value is kept. */
  active: boolean | null;
  note: string;
  problems: ImportProblem[];
}

export interface ParsedImport {
  /** The file has the Code and Level columns. */
  headerOk: boolean;
  rows: ImportRow[];
}

const norm = (v: string) => v.trim().toLowerCase();

/** Column titles in both languages, and the keys, to the column read. */
function headerMap(): Map<string, ImportColumn> {
  const map = new Map<string, ImportColumn>();
  for (const lang of ['en', 'vi'] as const) {
    const t = translator(lang);
    for (const c of IMPORT_COLUMNS) map.set(norm(t(`setup.org.export.${c}`)), c);
  }
  for (const c of IMPORT_COLUMNS) map.set(norm(c), c);
  return map;
}

/** A level by its code or its name in either language (Plant, Nhà máy, Dept, Khối…). */
function levelOf(value: string): OrgLevel | null {
  const v = norm(value);
  for (const level of ORG_LEVELS) {
    if (norm(level) === v) return level;
    for (const lang of ['en', 'vi'] as const) if (norm(translator(lang)(`setup.org.level.${level}`)) === v) return level;
  }
  return null;
}

const YES = new Set(['y', 'yes', 'true', '1', 'x', 'có']);
const NO = new Set(['n', 'no', 'false', '0', 'không']);

function activeOf(value: string, present: boolean): boolean | null | 'bad' {
  if (!present) return null;
  const v = norm(value);
  if (!v || YES.has(v)) return true;
  return NO.has(v) ? false : 'bad';
}

/** Reads the table and checks each row against the file itself and the tree on screen. */
export function parseOrgImport(text: string, draft: Draft): ParsedImport {
  const table = parseDelimited(text.trim()).filter((r) => r.some((c) => c.trim()));
  if (!table.length) return { headerOk: false, rows: [] };
  const map = headerMap();
  const at = new Map<ImportColumn, number>();
  table[0].forEach((title, i) => {
    const col = map.get(norm(title));
    if (col && !at.has(col)) at.set(col, i);
  });
  if (!at.has('code') || !at.has('level')) return { headerOk: false, rows: [] };
  const get = (r: string[], c: ImportColumn) => (at.has(c) ? (r[at.get(c) as number] ?? '').trim() : '');

  const rows: ImportRow[] = table.slice(1).map((r, i) => {
    const active = activeOf(get(r, 'active'), at.has('active'));
    const row: ImportRow = {
      line: i + 2,
      code: get(r, 'code').toUpperCase(),
      level: levelOf(get(r, 'level')),
      parent: get(r, 'parent').toUpperCase(),
      emsCode: get(r, 'emsCode'),
      budget: get(r, 'budget').toUpperCase(),
      processes: get(r, 'processes').split(/[,;\s]+/).map((p) => p.trim().toUpperCase()).filter(Boolean),
      active: active === 'bad' ? null : active,
      note: get(r, 'note'),
      problems: active === 'bad' ? ['ACTIVE_UNKNOWN'] : [],
    };
    return row;
  });

  const inFile = new Map<string, number>();
  for (const r of rows) inFile.set(r.code, (inFile.get(r.code) ?? 0) + 1);
  const inTree = new Set([...draft.nodes.values()].map((n) => n.code));
  for (const r of rows) {
    if (!r.code) r.problems.push('CODE_REQUIRED');
    else if ((inFile.get(r.code) ?? 0) > 1) r.problems.push('DUPLICATE');
    if (!r.level) r.problems.push('LEVEL_UNKNOWN');
    else if (r.level !== 'PLANT' && !r.parent) r.problems.push('PARENT_REQUIRED');
    else if (r.parent && !inFile.has(r.parent) && !inTree.has(r.parent)) r.problems.push('PARENT_UNKNOWN');
  }
  return { headerOk: true, rows };
}

/** A part or unit picks its processes; a team orders them; above team they come from the teams. */
const ownsProcesses = (level: OrgLevel) => level === 'TEAM' || level === 'PART' || level === 'UNIT';

/** The good rows as unsaved changes: a stored code is changed in place, a new one is added. */
export function applyOrgImport(draft: Draft, rows: readonly ImportRow[]): Draft {
  const good = rows.filter((r) => !r.problems.length && r.level);
  const nodes = new Map(draft.nodes);
  const keyOf = new Map([...nodes.values()].map((n) => [n.code, n.key]));
  for (const r of good) if (!keyOf.has(r.code)) keyOf.set(r.code, `new:import:${r.code}`);
  for (const r of good) {
    const key = keyOf.get(r.code) as string;
    const was: DraftNode = nodes.get(key) ?? newNode(key, r.code, r.level as OrgLevel, null);
    nodes.set(key, {
      ...was,
      level: was.isNew ? (r.level as OrgLevel) : was.level,
      parentKey: r.parent ? keyOf.get(r.parent) ?? null : null,
      emsCode: r.emsCode,
      budgetKey: r.budget ? keyOf.get(r.budget) ?? r.budget : null,
      isActive: r.active ?? was.isActive,
      note: r.note,
      ownProcesses: ownsProcesses(r.level as OrgLevel) ? r.processes : was.ownProcesses,
    });
  }
  return { ...draft, nodes, deleted: new Set([...draft.deleted].filter((k) => !good.some((r) => keyOf.get(r.code) === k))) };
}

/** The template: the export's titles and one example branch, plant to unit. */
export function importTemplate(t: (key: string) => string): string[][] {
  return [
    IMPORT_COLUMNS.map((c) => t(`setup.org.export.${c}`)),
    ['PLANT', '20001', '', '', '', '', 'Y', ''],
    ['DEPARTMENT', 'D-01', '20001', '', '', '', 'Y', ''],
    ['TEAM', 'T-01', 'D-01', '', '', 'PA, PB', 'Y', ''],
    ['PART', 'P-01', 'T-01', '', 'D-01', 'PA', 'Y', ''],
    ['UNIT', 'U-01', 'P-01', '', '', 'PA', 'Y', ''],
  ];
}
