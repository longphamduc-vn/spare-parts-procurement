/** Production models as an Excel file: the export, the template and reading an import back. */
import { translator } from '../../../i18n/translate';
import { modelKey, type ApiProductionModel } from '../../../services/modelsApi';
import type { ProcessConfig } from '../../../types/masterData';
import { parseDelimited } from '../../../utils/csv';
import { formatSyncTime } from '../../../utils/itemSync';
import type { ModelLine, ModelsDraft } from './modelsDraft';

export const IMPORT_COLUMNS = ['line', 'process', 'model', 'planned'] as const;
export const EXPORT_COLUMNS = [...IMPORT_COLUMNS, 'updatedBy', 'updatedAt'] as const;
type ImportColumn = (typeof IMPORT_COLUMNS)[number];
export type ExportColumn = (typeof EXPORT_COLUMNS)[number];

const yesNo = (v: boolean) => (v ? 'Y' : 'N');

/** The rows shown (unsaved changes as shown, deleted ones left out); the process by its code. */
export const exportRows = (lines: readonly ModelLine[]): Record<ExportColumn, string>[] =>
  lines
    .filter((l) => !l.deleted)
    .map((l) => ({
      line: l.line, process: l.process, model: l.model, planned: yesNo(l.isPlanned),
      updatedBy: l.stored?.updated_by ?? '', updatedAt: l.stored ? formatSyncTime(l.stored.updated_at) : '',
    }));

export type ImportProblem = 'REQUIRED' | 'PROCESS_UNKNOWN' | 'PLANNED_UNKNOWN' | 'DUPLICATE';

export interface ImportRow {
  line: number;
  lineId: string;
  process: string;
  model: string;
  isPlanned: boolean;
  problems: ImportProblem[];
}

const norm = (v: string) => v.trim().toLowerCase();
const YES = new Set(['', 'y', 'yes', 'true', '1', 'x', 'có']);
const NO = new Set(['n', 'no', 'false', '0', 'không']);

function headerMap(): Map<string, ImportColumn> {
  const map = new Map<string, ImportColumn>();
  for (const lang of ['en', 'vi'] as const) {
    const t = translator(lang);
    for (const c of IMPORT_COLUMNS) map.set(norm(t(`models.col.${c}`)), c);
  }
  for (const c of IMPORT_COLUMNS) map.set(c, c);
  return map;
}

/** The pasted table in the export's layout; null when the Line, Process or Model column is missing. */
export function parseModelImport(text: string, processes: readonly ProcessConfig[]): ImportRow[] | null {
  const table = parseDelimited(text.trim()).filter((r) => r.some((c) => c.trim()));
  if (!table.length) return null;
  const map = headerMap();
  const at = new Map<ImportColumn, number>();
  table[0].forEach((title, i) => {
    const col = map.get(norm(title));
    if (col && !at.has(col)) at.set(col, i);
  });
  if (!at.has('line') || !at.has('process') || !at.has('model')) return null;
  const get = (r: string[], c: ImportColumn) => (at.has(c) ? (r[at.get(c) ?? 0] ?? '').trim() : '');
  // A process by its code or its name.
  const codeOf = new Map(processes.flatMap((p) => [[norm(p.code), p.code], [norm(p.name), p.code]] as const));
  const rows = table.slice(1).map((r, i): ImportRow => {
    const planned = norm(get(r, 'planned'));
    const processText = get(r, 'process');
    const row: ImportRow = { line: i + 2, lineId: get(r, 'line'), process: codeOf.get(norm(processText)) ?? processText.toUpperCase(), model: get(r, 'model'), isPlanned: !NO.has(planned), problems: [] };
    if (!row.lineId || !row.process || !row.model) row.problems.push('REQUIRED');
    else if (!codeOf.has(norm(processText))) row.problems.push('PROCESS_UNKNOWN');
    if (!YES.has(planned) && !NO.has(planned)) row.problems.push('PLANNED_UNKNOWN');
    return row;
  });
  const seen = new Map<string, number>();
  const id = (r: ImportRow) => modelKey(r.lineId, r.process, r.model);
  for (const r of rows) seen.set(id(r), (seen.get(id(r)) ?? 0) + 1);
  for (const r of rows) if ((seen.get(id(r)) ?? 0) > 1) r.problems.push('DUPLICATE');
  return rows;
}

/** The good rows as changes: a stored row gets its flag, any other is added. */
export function applyModelImport(draft: ModelsDraft, items: readonly ApiProductionModel[], rows: readonly ImportRow[], nextKey: () => string): ModelsDraft {
  const stored = new Map(items.map((m) => [modelKey(m.line_id, m.process_code, m.model_code), m]));
  const edits = new Map(draft.edits);
  const added = new Map(draft.added);
  const deleted = new Set(draft.deleted);
  for (const r of rows.filter((x) => !x.problems.length)) {
    const key = modelKey(r.lineId, r.process, r.model);
    const was = stored.get(key);
    if (!was) {
      added.set(nextKey(), { line: r.lineId, process: r.process, model: r.model, isPlanned: r.isPlanned });
      continue;
    }
    deleted.delete(key);
    if (was.is_planned === r.isPlanned) edits.delete(key);
    else edits.set(key, r.isPlanned);
  }
  return { edits, added, deleted };
}
