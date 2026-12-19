/**
 * The process catalog as edited on screen (design v7: code, name, active, note; no order of its
 * own, a team orders its processes in Organisation). Changes stay on screen until Save sends them
 * in one batch; the server checks the whole batch.
 */
import type { ApiRow } from '../../../services/masterApi';
import type { ProcessConfig } from '../../../types/masterData';
import { translator } from '../../../i18n/translate';
import { parseDelimited } from '../../../utils/csv';
import { processCodeFor } from '../../../utils/processCode';

export interface ProcessValues {
  name: string;
  active: boolean;
  note: string;
}

/** A process added on screen: its code is typed, or made from its name at the save. */
export interface AddedProcess {
  code: string;
  values: ProcessValues;
}

export interface ProcessDraft {
  edits: ReadonlyMap<string, ProcessValues>;
  added: ReadonlyMap<string, AddedProcess>;
  deleted: ReadonlySet<string>;
}

export const EMPTY_DRAFT: ProcessDraft = { edits: new Map(), added: new Map(), deleted: new Set() };

export interface ProcessLine {
  key: string;
  code: string;
  values: ProcessValues;
  stored?: ProcessConfig;
  isNew: boolean;
  changed: boolean;
  deleted: boolean;
}

export type ProcessProblem = 'NAME_REQUIRED' | 'DUPLICATE';

export const valuesOf = (p: ProcessConfig): ProcessValues => ({ name: p.name, active: p.active, note: p.note ?? '' });

const same = (a: ProcessValues, b: ProcessValues) => a.name === b.name && a.active === b.active && a.note === b.note;

/** New processes first, then the stored ones by code. */
export function processLines(processes: readonly ProcessConfig[], draft: ProcessDraft): ProcessLine[] {
  const added = [...draft.added.entries()].map(([key, a]): ProcessLine => ({ key, code: a.code, values: a.values, isNew: true, changed: true, deleted: false }));
  const stored = [...processes]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((p): ProcessLine => {
      const values = draft.edits.get(p.code) ?? valuesOf(p);
      const deleted = draft.deleted.has(p.code);
      return { key: p.code, code: p.code, values, stored: p, isNew: false, changed: !deleted && !same(values, valuesOf(p)), deleted };
    });
  return [...added, ...stored];
}

export const changeCount = (lines: readonly ProcessLine[]): number => lines.filter((l) => l.changed || l.deleted).length;

/** What would be refused before it is sent: a name is required, a code is used once. */
export function processProblems(lines: readonly ProcessLine[]): Map<string, ProcessProblem> {
  const out = new Map<string, ProcessProblem>();
  const count = new Map<string, number>();
  for (const l of lines) if (l.code && !l.deleted) count.set(l.code, (count.get(l.code) ?? 0) + 1);
  for (const l of lines) {
    if (l.deleted) continue;
    if (!l.values.name.trim()) out.set(l.key, 'NAME_REQUIRED');
    else if (l.code && (count.get(l.code) ?? 0) > 1) out.set(l.key, 'DUPLICATE');
  }
  return out;
}

/** The batch for `/master/processes/bulk`; a new process without a code gets one made from its name. */
export function toBatch(lines: readonly ProcessLine[]): { upserts: ApiRow[]; deletes: string[] } {
  const taken = new Set(lines.map((l) => l.code).filter(Boolean));
  const upserts = lines
    .filter((l) => l.changed)
    .map((l) => {
      let code = l.code;
      if (!code) {
        code = processCodeFor(l.values.name, taken);
        taken.add(code);
      }
      return { code, name: l.values.name.trim(), is_active: l.values.active, note: l.values.note.trim() };
    });
  return { upserts, deletes: lines.filter((l) => l.deleted).map((l) => l.code) };
}

export const EXPORT_COLUMNS = ['code', 'name', 'active', 'note', 'usedBy', 'updatedBy', 'updatedAt'] as const;
export type ExportColumn = (typeof EXPORT_COLUMNS)[number];

export function exportRows(lines: readonly ProcessLine[], usedBy: (code: string) => string): Record<ExportColumn, string>[] {
  return lines
    .filter((l) => !l.deleted)
    .map((l) => ({
      code: l.code,
      name: l.values.name,
      active: l.values.active ? 'Y' : 'N',
      note: l.values.note,
      usedBy: l.code ? usedBy(l.code) : '',
      updatedBy: l.stored?.updatedBy ?? '',
      updatedAt: l.stored?.updatedAt?.slice(0, 16).replace('T', ' ') ?? '',
    }));
}

export const IMPORT_COLUMNS = ['code', 'name', 'active', 'note'] as const;
type ImportColumn = (typeof IMPORT_COLUMNS)[number];

export interface ImportRow {
  line: number;
  code: string;
  name: string;
  /** null: no Active column, the stored value is kept. */
  active: boolean | null;
  note: string;
  problems: ('NAME_REQUIRED' | 'DUPLICATE' | 'ACTIVE_UNKNOWN')[];
}

const norm = (v: string) => v.trim().toLowerCase();
const YES = new Set(['', 'y', 'yes', 'true', '1', 'x', 'có']);
const NO = new Set(['n', 'no', 'false', '0', 'không']);

function headerMap(): Map<string, ImportColumn> {
  const map = new Map<string, ImportColumn>();
  for (const lang of ['en', 'vi'] as const) {
    const t = translator(lang);
    for (const c of IMPORT_COLUMNS) map.set(norm(t(`setup.processes.col.${c}`)), c);
  }
  for (const c of IMPORT_COLUMNS) map.set(c, c);
  return map;
}

/** The pasted table in the export's layout; null when the Name column is missing. */
export function parseProcessImport(text: string): ImportRow[] | null {
  const table = parseDelimited(text.trim()).filter((r) => r.some((c) => c.trim()));
  if (!table.length) return null;
  const map = headerMap();
  const at = new Map<ImportColumn, number>();
  table[0].forEach((title, i) => {
    const col = map.get(norm(title));
    if (col && !at.has(col)) at.set(col, i);
  });
  if (!at.has('name')) return null;
  const get = (r: string[], c: ImportColumn) => (at.has(c) ? (r[at.get(c) as number] ?? '').trim() : '');
  const rows = table.slice(1).map((r, i): ImportRow => {
    const activeText = norm(get(r, 'active'));
    const active = !at.has('active') ? null : YES.has(activeText) ? true : NO.has(activeText) ? false : null;
    const row: ImportRow = { line: i + 2, code: get(r, 'code').toUpperCase(), name: get(r, 'name'), active, note: get(r, 'note'), problems: [] };
    if (!row.name) row.problems.push('NAME_REQUIRED');
    if (at.has('active') && active === null) row.problems.push('ACTIVE_UNKNOWN');
    return row;
  });
  const seen = new Map<string, number>();
  for (const r of rows) if (r.code) seen.set(r.code, (seen.get(r.code) ?? 0) + 1);
  for (const r of rows) if (r.code && (seen.get(r.code) ?? 0) > 1) r.problems.push('DUPLICATE');
  return rows;
}

/** Good rows as unsaved changes: a stored code is changed in place, any other row is added. */
export function applyProcessImport(draft: ProcessDraft, processes: readonly ProcessConfig[], rows: readonly ImportRow[]): ProcessDraft {
  const stored = new Map(processes.map((p) => [p.code, p]));
  const edits = new Map(draft.edits);
  const added = new Map(draft.added);
  const deleted = new Set(draft.deleted);
  rows
    .filter((r) => !r.problems.length)
    .forEach((r) => {
      const was = stored.get(r.code);
      if (was) {
        const before = edits.get(r.code) ?? valuesOf(was);
        edits.set(r.code, { name: r.name, active: r.active ?? before.active, note: r.note });
        deleted.delete(r.code);
      } else {
        added.set(`new:import:${r.line}`, { code: r.code, values: { name: r.name, active: r.active ?? true, note: r.note } });
      }
    });
  return { edits, added, deleted };
}
