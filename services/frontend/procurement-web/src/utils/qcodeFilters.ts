import type { NexacroItemInfo } from '../data/nexacroItems';
import { hasNoPrice } from './qcodeVerdict';

export type SortField =
  | 'item_code'
  | 'model'
  | 'maker'
  | 'vendor_name'
  | 'catalog_group'
  | 'description'
  | 'unit_price_sp'
  | 'onhand_qty'
  | 'moq'
  | 'po_qty'
  | 'interlocks'
  | 'lead_time';

export type SortDirection = 'asc' | 'desc';

/** Conditions of the Q-Code lookup: only a keyword over the codes looked up in EMS (EMS is searched by code). */
export interface QCodeFilters {
  /** Words that must all match; "-word" excludes, "exact phrase" in quotes. */
  keyword: string;
}

export const EMPTY_FILTERS: QCodeFilters = { keyword: '' };

/** Quantity on its way: requested + PO stand-by + PO remained (EMS item detail). */
export const onOrderQty = (i: Pick<NexacroItemInfo, 'request_qty' | 'po_standby_qty' | 'po_remained_qty'>) =>
  (i.request_qty ?? 0) + (i.po_standby_qty ?? 0) + (i.po_remained_qty ?? 0);

/** What the keyword search needs to know about each code (its team name is searched too). */
export interface CodeFlags {
  customName: (code: string) => string | undefined;
}

/** Keyword tokens: words (all must match), "-word" to exclude, quoted phrases kept together. */
export function parseKeyword(raw: string): { include: string[]; exclude: string[] } {
  const include: string[] = [];
  const exclude: string[] = [];
  for (const m of raw.matchAll(/(-?)"([^"]+)"|(-?)(\S+)/g)) {
    const neg = (m[1] ?? m[3]) === '-';
    const word = (m[2] ?? m[4] ?? '').trim().toLowerCase();
    if (!word || word === '-') continue;
    (neg ? exclude : include).push(word);
  }
  return { include, exclude };
}

export interface InterlockBadge {
  /** Also the badge's text key: `qcode.interlockBadge.<key>`. */
  key: string;
  /** Numbers the text shows (aging days, quantities). */
  vars?: Record<string, number>;
  tone: 'danger' | 'warning' | 'blue' | 'purple' | 'success' | 'neutral';
  weight: number;
}

/**
 * Active interlocks for an item, most severe first. Blocking weights (>= 900)
 * exceed the sum of all warning weights, so a blocker always sorts first.
 */
export function activeInterlocks(item: NexacroItemInfo): InterlockBadge[] {
  const list: InterlockBadge[] = [];
  if (item.interlock_stop_po) list.push({ key: 'stop', tone: 'danger', weight: 1000 });
  if (item.interlock_disuse) list.push({ key: 'disuse', tone: 'danger', weight: 900 });
  if (hasNoPrice(item)) list.push({ key: 'price', tone: 'warning', weight: 50 });
  if (item.interlock_aging) list.push({ key: 'aging', vars: { days: item.aging_days }, tone: 'warning', weight: 40 });
  if (item.interlock_transfer) list.push({ key: 'wh2', vars: { qty: item.transfer_qty }, tone: 'blue', weight: 30 });
  if (item.interlock_wait_repair) list.push({ key: 'repair', vars: { qty: item.wait_repair_qty }, tone: 'purple', weight: 20 });
  if (item.interlock_qlty_mgt_target) list.push({ key: 'qlty', tone: 'neutral', weight: 10 });
  if (item.interlock_po_opt_target) list.push({ key: 'poopt', tone: 'neutral', weight: 5 });
  if (item.interlock_ci_flag) list.push({ key: 'ci', tone: 'success', weight: 1 });
  return list;
}

/** Sum of interlock weights: one blocking interlock outranks any number of warnings. */
export function interlockSeverity(item: NexacroItemInfo): number {
  return activeInterlocks(item).reduce((sum, b) => sum + b.weight, 0);
}

/** Lower-cased catalog fields of an item, built once per item (the custom name is checked apart, it can change). */
const TEXT_CACHE = new WeakMap<NexacroItemInfo, string>();
function catalogText(item: NexacroItemInfo): string {
  let text = TEXT_CACHE.get(item);
  if (text === undefined) {
    text = [item.item_code, item.model, item.description, item.maker, item.vendor_name, item.catalog_group]
      .filter(Boolean)
      .join(' \u0000 ')
      .toLowerCase();
    TEXT_CACHE.set(item, text);
  }
  return text;
}


export function filterItems(
  items: readonly NexacroItemInfo[],
  filters: QCodeFilters,
  flags: CodeFlags,
): NexacroItemInfo[] {
  const { include, exclude } = parseKeyword({ ...EMPTY_FILTERS, ...filters }.keyword);
  if (!include.length && !exclude.length) return [...items];
  return items.filter((item) => {
    const custom = flags.customName(item.item_code)?.toLowerCase();
    const text = catalogText(item);
    const has = (w: string) => text.includes(w) || Boolean(custom?.includes(w));
    return include.every(has) && !exclude.some(has);
  });
}

export function sortItems(
  items: readonly NexacroItemInfo[],
  field: SortField | null,
  direction: SortDirection,
  leadTime: (code: string) => number | undefined = () => undefined,
): NexacroItemInfo[] {
  const list = [...items];
  if (!field) return list;
  const text = (a: string | undefined, b: string | undefined) => (a || '').localeCompare(b || '');
  // Interlock severity once per item, not once per comparison (n log n comparisons on large lists).
  const severity = new Map<NexacroItemInfo, number>();
  if (field === 'interlocks') for (const i of list) severity.set(i, interlockSeverity(i));
  list.sort((a, b) => {
    let c = 0;
    switch (field) {
      case 'item_code':
      case 'model':
      case 'maker':
      case 'vendor_name':
      case 'catalog_group':
      case 'description':
        c = text(a[field], b[field]);
        break;
      case 'lead_time': {
        // EMS lead time (target-stock detail) first, the team setting when EMS has none.
        const la = a.lead_time_days ?? leadTime(a.item_code);
        const lb = b.lead_time_days ?? leadTime(b.item_code);
        c = la !== undefined && lb !== undefined ? la - lb : la !== undefined ? -1 : lb !== undefined ? 1 : 0;
        break;
      }
      case 'unit_price_sp':
        // The PO price (price-by-site) is shown; the reference price only orders codes without one.
        c = (a.unit_price_po ?? a.unit_price_sp) - (b.unit_price_po ?? b.unit_price_sp);
        break;
      case 'moq':
        c = (a.min_order_qty || 0) - (b.min_order_qty || 0);
        break;
      case 'po_qty':
        c = onOrderQty(a) - onOrderQty(b);
        break;
      case 'onhand_qty':
        c = a.available_qty - b.available_qty || a.onhand_qty - b.onhand_qty;
        break;
      case 'interlocks':
        c = severity.get(a)! - severity.get(b)!;
        break;
    }
    return direction === 'asc' ? c : -c;
  });
  return list;
}

/** Unique, de-duplicated, upper-cased codes from pasted text (newlines, commas, spaces, tabs). */
export function parseCodeList(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of raw.split(/[\s,;]+/)) {
    const code = token.trim().toUpperCase();
    if (code && !seen.has(code)) {
      seen.add(code);
      out.push(code);
    }
  }
  return out;
}
