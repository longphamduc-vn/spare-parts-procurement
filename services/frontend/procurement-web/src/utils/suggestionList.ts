import type { NexacroItemInfo } from '../data/nexacroItems';
import type { ReplenishmentSuggestion, SuggestionUrgency } from '../types/replenishment';
import type { DisplayPrice } from './displayPrice';
import type { SortState } from '../components/common/SortHeader';

/** Most urgent first: the order of the chips, the groups and the default sort. */
export const URGENCY_ORDER: SuggestionUrgency[] = ['OVERDUE', 'OUT_OF_STOCK', 'BELOW_MIN', 'UPCOMING'];

export type SuggestionSortField = 'code' | 'stock' | 'leadTime' | 'price' | 'amount';
/** Numbers start with the largest. */
export const SUGGESTION_DESC_FIRST: readonly SuggestionSortField[] = ['stock', 'leadTime', 'price', 'amount'];

/** One table row: the suggestion with what the screen looked up for it. */
export interface SuggestionRow {
  s: ReplenishmentSuggestion;
  item: NexacroItemInfo;
  customName: string;
  price: DisplayPrice | null;
  qty: number;
  leadTime?: number;
}

export const rowAmount = (r: SuggestionRow): number | null => (r.price ? r.price.usd * r.qty : null);

/** The find box: code (rule or purchase), custom name, description, maker, model. */
export function matchesFind(r: SuggestionRow, text: string): boolean {
  const q = text.trim().toLowerCase();
  if (!q) return true;
  return [r.s.purchaseCode, r.s.itemCode, r.customName, r.item.description, r.item.maker, r.item.model]
    .some((v) => (v ?? '').toLowerCase().includes(q));
}

const byUrgency = (a: SuggestionRow, b: SuggestionRow) =>
  URGENCY_ORDER.indexOf(a.s.urgency) - URGENCY_ORDER.indexOf(b.s.urgency) ||
  (a.s.daysUntilDue ?? 0) - (b.s.daysUntilDue ?? 0) ||
  a.s.purchaseCode.localeCompare(b.s.purchaseCode);

/** Unsorted (field null) = by urgency, most overdue first; unknown values go last either way. */
export function sortSuggestions(rows: SuggestionRow[], sort: SortState<SuggestionSortField>): SuggestionRow[] {
  const { field, direction } = sort;
  if (!field) return [...rows].sort(byUrgency);
  const value = (r: SuggestionRow): number | string | null => {
    switch (field) {
      case 'code':
        return r.s.purchaseCode;
      case 'stock':
        return r.item.available_qty;
      case 'leadTime':
        return r.leadTime ?? null;
      case 'price':
        return r.price?.usd ?? null;
      case 'amount':
        return rowAmount(r);
    }
  };
  const sign = direction === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null || vb === null) return va === vb ? byUrgency(a, b) : va === null ? 1 : -1;
    const c = typeof va === 'string' ? va.localeCompare(String(vb)) : va - Number(vb);
    return c * sign || byUrgency(a, b);
  });
}

/** Labels the export needs from the screen (translated titles, team names). */
export interface SuggestionExportLabels {
  /** Column titles, in the order of the export. */
  header: readonly string[];
  urgency: (u: SuggestionUrgency) => string;
  team: (teamId: string) => string;
}

/** The rows as shown (filters, find, sort), as a table for a CSV file; header first. */
export function suggestionsTable(rows: readonly SuggestionRow[], labels: SuggestionExportLabels): (string | number | undefined)[][] {
  const money = (n: number | null) => (n === null ? '' : Math.round(n * 100) / 100);
  return [
    [...labels.header],
    ...rows.map((r) => [
      r.s.purchaseCode,
      r.s.purchaseCode !== r.s.itemCode ? r.s.itemCode : '',
      r.customName,
      r.item.description,
      labels.team(r.s.team),
      r.s.processStep ?? '',
      labels.urgency(r.s.urgency),
      r.s.nextDueAt?.slice(0, 10) ?? '',
      r.s.availableQty,
      r.s.openQty,
      r.qty,
      r.leadTime,
      money(r.price?.usd ?? null),
      money(rowAmount(r)),
    ]),
  ];
}
