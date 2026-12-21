/**
 * Changes of the Register tab kept until Save: rows added, changed or deleted on targets, and codes
 * added to or taken from the process. A save sends them all at once (one reason).
 */
import type { EbomItemInfo, EbomProcess, EbomRow, ProcessChanges } from '../../../types/ebom';

export interface DraftRow {
  target_code: string;
  item: string;
  qty: number;
  note: string;
}

export interface RegisterDraft {
  /** `target|item` -> the row after the save (new or changed). */
  rows: ReadonlyMap<string, DraftRow>;
  /** `target|item` of stored rows to delete. */
  rowDeletes: ReadonlySet<string>;
  /** Codes to add to the process. */
  codes: ReadonlyMap<string, string>;
  codeDeletes: ReadonlySet<string>;
}

export const EMPTY_DRAFT: RegisterDraft = { rows: new Map(), rowDeletes: new Set(), codes: new Map(), codeDeletes: new Set() };

export const rowKey = (target: string, item: string) => `${target}|${item}`;

/** A row as shown: stored or drafted, with what the draft does to it. */
export interface ShownRow extends DraftRow {
  stored?: EbomRow;
  effective: boolean;
  state: 'stored' | 'new' | 'changed' | 'deleted';
}

/** The rows of the process after the draft (deleted ones kept, marked, so they can be restored). */
export function shownRows(data: EbomProcess, draft: RegisterDraft): ShownRow[] {
  const out = new Map<string, ShownRow>();
  for (const r of data.rows) {
    const k = rowKey(r.target_code, r.item);
    const next = draft.rows.get(k);
    const state = draft.rowDeletes.has(k) ? 'deleted' : next ? 'changed' : 'stored';
    out.set(k, { ...r, ...(next ?? {}), stored: r, state });
  }
  for (const [k, r] of draft.rows) if (!out.has(k)) out.set(k, { ...r, effective: true, state: 'new' });
  return [...out.values()];
}

/** Add or change a row; a row equal to the stored one leaves the draft. */
export function putRow(draft: RegisterDraft, data: EbomProcess, row: DraftRow): RegisterDraft {
  const k = rowKey(row.target_code, row.item);
  const stored = data.rows.find((r) => rowKey(r.target_code, r.item) === k);
  const rows = new Map(draft.rows);
  const rowDeletes = new Set(draft.rowDeletes);
  rowDeletes.delete(k);
  if (stored && stored.qty === row.qty && stored.note === row.note) rows.delete(k);
  else rows.set(k, row);
  return { ...draft, rows, rowDeletes };
}

/** Delete a row (a stored one is marked; a drafted one goes), or bring a deleted one back. */
export function toggleDelete(draft: RegisterDraft, data: EbomProcess, target: string, item: string): RegisterDraft {
  const k = rowKey(target, item);
  const rows = new Map(draft.rows);
  const rowDeletes = new Set(draft.rowDeletes);
  const isStored = data.rows.some((r) => rowKey(r.target_code, r.item) === k);
  if (rowDeletes.has(k)) rowDeletes.delete(k);
  else {
    if (isStored) rowDeletes.add(k);
    rows.delete(k);
  }
  return { ...draft, rows, rowDeletes };
}

export function addCodes(draft: RegisterDraft, data: EbomProcess, items: readonly string[]): RegisterDraft {
  const codes = new Map(draft.codes);
  const codeDeletes = new Set(draft.codeDeletes);
  for (const item of items) {
    if (codeDeletes.delete(item)) continue;
    if (!data.codes.some((c) => c.item === item)) codes.set(item, '');
  }
  return { ...draft, codes, codeDeletes };
}

export function toggleCodeDelete(draft: RegisterDraft, data: EbomProcess, item: string): RegisterDraft {
  const codes = new Map(draft.codes);
  const codeDeletes = new Set(draft.codeDeletes);
  if (codes.delete(item)) return { ...draft, codes };
  if (codeDeletes.has(item)) codeDeletes.delete(item);
  else if (data.codes.some((c) => c.item === item)) codeDeletes.add(item);
  return { ...draft, codeDeletes };
}

export const draftCount = (d: RegisterDraft) => d.rows.size + d.rowDeletes.size + d.codes.size + d.codeDeletes.size;

/** The save of the draft, with the time each stored row was read (a row changed since is refused). */
export function draftChanges(draft: RegisterDraft, data: EbomProcess): Partial<ProcessChanges> {
  const stored = new Map(data.rows.map((r) => [rowKey(r.target_code, r.item), r]));
  return {
    rows: [...draft.rows].map(([k, r]) => ({ ...r, updated_at: stored.get(k)?.updated_at ?? null })),
    row_deletes: [...draft.rowDeletes].map((k) => {
      const [target_code, item] = k.split('|');
      return { target_code, item };
    }),
    codes: [...draft.codes].map(([item, note]) => ({ item, note, updated_at: null })),
    code_deletes: [...draft.codeDeletes],
  };
}

/** The code of the row that already holds `item` or one of its substitute codes on `target`, if any. */
export function familyRow(rows: readonly ShownRow[], infos: ReadonlyMap<string, EbomItemInfo>, target: string, item: string): ShownRow | undefined {
  const group = infos.get(item)?.substitute_group_id;
  return rows.find((r) => r.target_code === target && r.state !== 'deleted'
    && (r.item === item || (!!group && infos.get(r.item)?.substitute_group_id === group)));
}

export interface AddResult {
  draft: RegisterDraft;
  /** Codes that went into the row of their substitute group (or were already on the target). */
  merged: { target: string; item: string }[];
}

/** Add codes to targets with one quantity; a code whose group already has a row there joins that row. */
export function addRows(
  draft: RegisterDraft,
  data: EbomProcess,
  add: { targets: readonly string[]; items: readonly string[]; qty: number; infos: ReadonlyMap<string, EbomItemInfo> },
): AddResult {
  const { infos } = add;
  let next = draft;
  const merged: AddResult['merged'] = [];
  for (const target of add.targets) {
    for (const item of add.items) {
      if (familyRow(shownRows(data, next), infos, target, item)) merged.push({ target, item });
      else next = putRow(next, data, { target_code: target, item, qty: add.qty, note: '' });
    }
  }
  return { draft: next, merged };
}
