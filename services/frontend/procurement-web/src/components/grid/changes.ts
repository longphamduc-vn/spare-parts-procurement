import { fromCell, isBlank, sameValue, type CellValue } from './cells';
import type { Draft, GridChanges, GridColumn, GridSaveError, RowStatus } from './types';

/** Uid of a grid row: "k:<key>" for a stored row, "n:<n>" for a new one. Kept in a hidden column. */
export const storedUid = (key: string) => `k:${key}`;

export interface GridRowState {
  /** Row number in the grid (blank rows count too), used for the error keys. */
  index: number;
  uid: string;
  status: RowStatus;
  /** Row key as typed (new rows) or as stored. */
  key: string;
  draft: Draft;
}

export interface GridState {
  rows: GridRowState[];
  deletes: string[];
  /** Problems by "<grid row>:<column key>" ("<grid row>:" for the whole row). */
  errors: Map<string, string>;
  /** Server problems of rows no longer in the grid (e.g. a delete refused: IN_USE). */
  general: string[];
  changes: GridChanges;
  /** Number of rows added, changed and deleted. */
  dirty: number;
}

/**
 * Compare the grid (uid + cells of each row) with the stored rows and check every cell.
 * Blank new rows are ignored; stored rows missing from the grid are deletes.
 */
export function gridState<T>(
  columns: GridColumn<T>[],
  keyColumn: string,
  stored: Map<string, Draft>,
  matrix: { uid: string; cells: CellValue[] }[],
  serverErrors: GridSaveError[] = [],
): GridState {
  const rows: GridRowState[] = [];
  const errors = new Map<string, string>();
  const seen = new Map<string, number>();

  matrix.forEach(({ uid, cells }, index) => {
    const draft: Draft = {};
    columns.forEach((c, i) => (draft[c.key] = fromCell(c, cells[i])));
    const original = uid.startsWith('k:') ? stored.get(uid.slice(2)) : undefined;
    const editable = columns.filter((c) => !c.readOnly);
    if (!original && editable.every((c) => isBlank(draft[c.key]))) return; // empty row
    const status: RowStatus = !original ? 'new' : editable.some((c) => !sameValue(draft[c.key], original[c.key])) ? 'changed' : 'same';
    const key = String(original ? uid.slice(2) : draft[keyColumn] ?? '');
    rows.push({ index, uid, status, key, draft });
    if (status === 'same') return;

    for (const c of editable) {
      const v = draft[c.key];
      let problem: string | null = null;
      if (c.required && isBlank(v)) problem = `${c.title} is required.`;
      else if (c.type === 'number' && typeof v === 'string' && v !== '') problem = `${c.title}: "${v}" is not a number.`;
      else if (c.options && !isBlank(v)) {
        const allowed = new Set(c.options.map((o) => o.value));
        const unknown = (Array.isArray(v) ? v : [String(v)]).filter((x) => !allowed.has(x));
        if (unknown.length) problem = `${c.title}: unknown ${unknown.join(', ')}.`;
      }
      if (!problem && c.validate) problem = c.validate(v, draft);
      if (problem) errors.set(`${index}:${c.key}`, problem);
    }
    if (original && !sameValue(draft[keyColumn], original[keyColumn])) {
      errors.set(`${index}:${keyColumn}`, 'The code of a stored row cannot change: add a new row and delete this one.');
    }
  });

  rows.forEach((r) => {
    const k = String(r.draft[keyColumn] ?? '').toLowerCase();
    if (!k) return;
    const first = seen.get(k);
    if (first === undefined) seen.set(k, r.index);
    else errors.set(`${r.index}:${keyColumn}`, `${r.draft[keyColumn]} is already in row ${first + 1}.`);
  });

  const general: string[] = [];
  for (const e of serverErrors) {
    const row = rows.find((r) => r.key === e.key || String(r.draft[keyColumn]) === e.key);
    if (!row) {
      general.push(e.key ? `${e.key}: ${e.message}` : e.message);
      continue;
    }
    const col = columns.find((c) => (c.apiField ?? c.key) === e.field);
    errors.set(`${row.index}:${col ? col.key : ''}`, e.message);
  }

  const present = new Set(rows.filter((r) => r.uid.startsWith('k:')).map((r) => r.uid.slice(2)));
  const deletes = [...stored.keys()].filter((k) => !present.has(k));
  const upserts = rows
    .filter((r) => r.status !== 'same')
    .map((r) => ({ draft: r.draft, key: r.status === 'new' ? String(r.draft[keyColumn] ?? '') : r.key, isNew: r.status === 'new' }));
  return { rows, deletes, errors, general, changes: { upserts, deletes }, dirty: upserts.length + deletes.length };
}

/** Problems that belong to no cell (deleted rows, whole rows), for the message line. */
export function generalErrors(state: GridState): string[] {
  return [...state.general, ...[...state.errors.entries()].filter(([k]) => k.endsWith(':')).map(([, v]) => v)];
}
