/**
 * Mapping and formatting layer between procurement-api item/status responses and
 * NexacroItemInfo used by Q-Code Lookup (/qcode-lookup) in SSO mode.
 *
 * Dev/test mode continues to use NEXACRO_ITEMS_DB / lookupQCode / searchCatalogLocal directly.
 */
import type { NexacroItemInfo } from '../data/nexacroItems';
import type { BlockReason, CatalogItem, ItemStatus } from './itemsApi';
import { qcodeStatusLabels, type UiLang } from '../utils/qcodeStatusLabels';
import { hasPrice } from '../utils/qcodeVerdict';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Convert an API catalog item + optional stored ItemStatus into NexacroItemInfo.
 * Fields without an EMS source are left blank (0, false, or "") — never fabricated.
 */
export function toItemInfo(catalog: CatalogItem, status?: ItemStatus | null): NexacroItemInfo {
  const st = status ?? catalog.status ?? null;
  return {
    item_code: catalog.item,
    status: st?.item_status_code || 'Active',
    description: catalog.item_desc || '',
    model: catalog.model || '',
    maker: catalog.maker || '',
    vendor_name: st?.vendor_name || '',
    uom: st?.uom || '',
    catalog_group: catalog.catalog_group || '',
    buy_item_type: st?.buy_item_type || '',
    // unitPriceNew / unitPriceSp: reference price only (never used as purchase price)
    unit_price_sp: st?.ref_price ?? 0,
    unit_price_spr: 0,
    unit_price_po: st?.unit_price_po ?? st?.unit_price_po_exact ?? null,
    min_order_qty: st?.min_order_qty ?? 0,
    lead_time_days: st?.lead_time_days ?? undefined,
    request_qty: st?.request_qty ?? undefined,
    po_standby_qty: st?.po_standby_qty ?? undefined,
    po_remained_qty: st?.po_remained_qty ?? undefined,
    // Warehouse-wide stock (display only, never used for conclusions)
    onhand_qty: st?.onhand_qty ?? 0,
    allocated_qty: st?.allocated_qty ?? 0,
    available_qty: st?.available_qty ?? 0,
    team_stock: st?.team_stock ?? [],
    image_url: '',
    fdm_url: st?.fdm_url || '',
    // Interlocks from purchasing.item_po_status.list / item-detail
    interlock_disuse: st?.disuse ?? false,
    disuse_reason_category: '',
    disuse_detail_reason: '',
    interlock_aging: st?.aging ?? false,
    aging_days: 0,
    aging_detail_reason: '',
    unit_price_status_code: st?.unit_price_status_code || '',
    unit_price_status_detail: '',
    unit_price_flag: st?.unit_price_flag || '',
    interlock_stop_po: Boolean(st?.stop_po || st?.stop_po_detail),
    stop_po_reason_category: '',
    stop_po_detail_reason: st?.stop_po_reason || '',
    interlock_transfer: st?.transfer ?? false,
    transfer_qty: st?.stock_transfer_qty ?? st?.transfer_qty ?? 0,
    interlock_wait_repair: st?.wait_repair ?? false,
    wait_repair_qty: st?.stock_wait_repair_qty ?? st?.wait_repair_qty ?? 0,
    interlock_po_opt_target: st?.po_opt_target ?? false,
    interlock_qlty_mgt_target: st?.quality_mgt_target ?? false,
    interlock_ci_flag: false,
    eol_replacement_code: undefined,
    hold_reason: st?.hold_reason || '',
    status_checked_at: st?.checked_at ?? null,
    detail_checked_at: st?.detail_checked_at ?? null,
    status_changed_at: st?.status_changed_at ?? null,
    status_last_error: st?.last_error || '',
    from_ems_api: true,
  };
}

export interface PriceAgeInfo {
  text: string;
  stale: boolean;
  unchecked: boolean;
}

/** Format the latest price/status check timestamp for the per-row badge. */
export function formatPriceAge(
  checkedAt: string | null | undefined,
  lang: UiLang = 'en',
  now: Date = new Date(),
): PriceAgeInfo {
  const l = qcodeStatusLabels(lang);
  if (!checkedAt) {
    return { text: l.priceUnchecked, stale: false, unchecked: true };
  }
  const dt = new Date(checkedAt);
  if (Number.isNaN(dt.getTime())) {
    return { text: l.priceUnchecked, stale: false, unchecked: true };
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  const sameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();
  const stale = now.getTime() - dt.getTime() > DAY_MS;
  const datePart = sameDay
    ? `${hhmm} ${l.todayWord}`
    : `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${hhmm}`;
  return {
    text: `${l.pricePrefix}: ${datePart}`,
    stale,
    unchecked: false,
  };
}

/** True when ``statusChangedAt`` is within the last 24 hours. */
export function isRecentlyChanged(
  statusChangedAt: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!statusChangedAt) return false;
  const dt = new Date(statusChangedAt);
  if (Number.isNaN(dt.getTime())) return false;
  const diff = now.getTime() - dt.getTime();
  return diff >= 0 && diff <= DAY_MS;
}

/** Format a USD amount for display, returning '—' when null/undefined/NaN. */
export function formatUsd(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return '—';
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** True when a prior Stop PO was lifted (stop_po=false, stop_po_reason='', stop_po_requestor!=''). */
export function isStopPoReactivated(st: ItemStatus | null | undefined): boolean {
  if (!st) return false;
  return !st.stop_po && !st.stop_po_reason && Boolean(st.stop_po_requestor);
}

export interface SitePriceRow {
  org: string;
  usd: number;
  isOwn: boolean;
  isLowest: boolean;
}

/** Build sorted site-price rows from `price_by_site`, marking the own site (`own_site`) and the lowest-price site. */
export function sitePriceRows(st: ItemStatus | null | undefined): SitePriceRow[] {
  const map = st?.price_by_site;
  if (!map || typeof map !== 'object') return [];
  const entries = Object.entries(map).filter(([, usd]) => typeof usd === 'number' && !Number.isNaN(usd));
  if (entries.length === 0) return [];
  const minUsd = Math.min(...entries.map(([, usd]) => usd));
  const lowestOrg = st?.lowest_unit_price_org || '';
  return entries
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([org, usd]) => ({
      org,
      usd,
      isOwn: org === st?.own_site,
      isLowest: lowestOrg ? org === lowestOrg : usd === minUsd,
    }));
}

/** Effective purchase block state, preferring `can_purchase` and `block_reasons` from the API. */
export function effectiveBlock(st: ItemStatus | null | undefined): {
  canPurchase: boolean;
  reasons: BlockReason[];
} {
  if (!st) return { canPurchase: true, reasons: [] };
  if (typeof st.can_purchase === 'boolean' && Array.isArray(st.block_reasons)) {
    return { canPurchase: st.can_purchase, reasons: st.block_reasons };
  }
  const reasons: BlockReason[] = [];
  if (st.stop_po) reasons.push('STOP_PO');
  if (!hasPrice(st.unit_price_status_code)) reasons.push('NO_PRICE');
  if (st.disuse) reasons.push('DISUSE');
  const canPurchase = !st.stop_po && hasPrice(st.unit_price_status_code);
  return { canPurchase, reasons };
}

const PHASE_ORDER = ['stock', 'interlock', 'price', 'target', 'detail'] as const;
const PHASE_LABEL_KEY = {
  stock: 'phaseStock',
  interlock: 'phaseInterlock',
  price: 'phasePrice',
  target: 'phaseTarget',
  detail: 'phaseDetail',
} as const;

/**
 * Progress of a status refresh job, in %.
 * The 4 batch steps (stock-status, interlock, price-by-site, target-stock detail) each take 15 %; the item-detail step takes the last
 * 40 % by finished codes. A job without `phase` (older API) uses finished codes only.
 */
export function refreshProgressPct(job: {
  total: number;
  done: number;
  failed: number;
  skipped: number;
  phase?: string;
}): number {
  if (job.total <= 0) return 0;
  const ratio = Math.min(1, (job.done + job.failed + job.skipped) / job.total);
  const idx = PHASE_ORDER.indexOf((job.phase ?? '') as (typeof PHASE_ORDER)[number]);
  if (idx < 0) return Math.round(ratio * 100);
  if (idx < 4) return idx * 15;
  return Math.round(60 + ratio * 40);
}

/** Label of the current refresh step ("" when unknown). */
export function refreshPhaseLabel(phase: string | undefined, lang: UiLang): string {
  const key = PHASE_LABEL_KEY[(phase ?? '') as keyof typeof PHASE_LABEL_KEY];
  return key ? qcodeStatusLabels(lang)[key] : '';
}
