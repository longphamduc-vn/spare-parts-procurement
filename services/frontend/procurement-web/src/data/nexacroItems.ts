// Extracted and normalized from nexacro_api YAML specification
// Full offline dataset for batch Q-Code lookup & interlock evaluation (100% English)
import type { TeamStockEntry } from '../services/itemsApi';

export interface NexacroItemInfo {
  item_code: string;
  status: string;
  description: string;
  model: string;
  maker: string;
  vendor_name: string;
  uom: string;
  catalog_group: string; // Q4. catalog group
  buy_item_type: string;
  unit_price_sp: number;
  unit_price_spr: number;
  min_order_qty: number;
  /** Master package quantity, when EMS has one. */
  mpq?: number;
  /** Requested in EMS, not on a PO yet (item detail ds_Inv.requestQty). */
  request_qty?: number;
  /** On a PO that waits for approval / sending (ds_Inv.poWaitingQty). */
  po_standby_qty?: number;
  /** Ordered, not received yet (ds_Inv.notReceivingQty). */
  po_remained_qty?: number;
  /** Supplier lead time in days, when EMS provides it (see realLeadTime). */
  lead_time_days?: number;
  // On-hand breakdown
  onhand_qty: number;       // Total Onhand
  allocated_qty: number;   // Allocated
  available_qty: number;   // Available
  team_stock?: TeamStockEntry[];
  image_url: string;
  fdm_url: string;
  // 10 Detailed Interlocks
  interlock_disuse: boolean;              // 1. disuse
  disuse_reason_category: string;
  disuse_detail_reason: string;

  interlock_aging: boolean;               // 2. aging
  aging_days: number;
  aging_detail_reason: string;

  unit_price_status_code: string;         // 3. unitPrice (UP001, UP003, UP004, UP005)
  unit_price_status_detail: string;
  unit_price_flag: string;

  interlock_stop_po: boolean;             // 4. stopPo
  stop_po_reason_category: string;
  stop_po_detail_reason: string;

  interlock_transfer: boolean;            // 5. transfer
  transfer_qty: number;
  transfer_source_dept?: string;

  interlock_wait_repair: boolean;         // 7. waitRepair
  wait_repair_qty: number;

  interlock_po_opt_target: boolean;       // 8. poOptTarget
  interlock_qlty_mgt_target: boolean;     // 9. qltyMgtTargetFlag
  interlock_ci_flag: boolean;             // 10. CI Flag

  // Substitute codes
  ci_code?: string;
  eol_replacement_code?: string;
  duplicate_code?: string;

  hold_reason: string;
  stock_department?: string;
  /** PO unit price from item-detail (distinct from unit_price_sp reference price). */
  unit_price_po?: number | null;
  /** ISO timestamp when interlocks were last checked in EMS. */
  status_checked_at?: string | null;
  /** ISO timestamp when item-detail detail was last checked in EMS. */
  detail_checked_at?: string | null;
  /** ISO timestamp of the latest recorded status change. */
  status_changed_at?: string | null;
  /** Last EMS refresh error for this item, if any. */
  status_last_error?: string;
  /** True when mapped from procurement-api (SSO mode), so unsourced flags render as "—". */
  from_ems_api?: boolean;
}

/**
 * Items known to the app, by code: no items are built in. Signed in, the codes in use are read
 * from procurement-api (services/itemRegistry.ts); tests register theirs (src/test/setup.ts loads
 * src/test/fixtures/items.json). Filled through `registerItems`; screens read `lookupQCode`.
 */
export const NEXACRO_ITEMS_DB: Record<string, NexacroItemInfo> = {};

const listeners = new Set<() => void>();
let registryVersion = 0;

/** Add or replace items (by code); screens that subscribed render again. */
export function registerItems(items: NexacroItemInfo[]): void {
  if (items.length === 0) return;
  for (const item of items) NEXACRO_ITEMS_DB[item.item_code] = item;
  CODE_INDEX = null;
  registryVersion += 1;
  listeners.forEach((l) => l());
}

/** Forget every item (tests, sign-out). */
export function clearItems(): void {
  for (const code of Object.keys(NEXACRO_ITEMS_DB)) delete NEXACRO_ITEMS_DB[code];
  CODE_INDEX = null;
  registryVersion += 1;
  listeners.forEach((l) => l());
}

export function subscribeItems(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Changes on every registration: a render dependency for screens reading `lookupQCode`. */
export function itemsVersion(): number {
  return registryVersion;
}

/** EMS item status with the interlocks applied: an item under Stop PO or Disuse is not "Active". */
export function effectiveStatus(item: Pick<NexacroItemInfo, 'status' | 'interlock_stop_po' | 'interlock_disuse'>): 'Active' | 'Stop PO' | 'Disuse' | string {
  if (item.interlock_disuse) return 'Disuse';
  if (item.interlock_stop_po || /^stop\s*po$/i.test(item.status)) return 'Stop PO';
  return item.status || 'Active';
}

/** Upper-cased code -> item, built once: a miss no longer scans every key (large catalogs). */
let CODE_INDEX: Map<string, NexacroItemInfo> | null = null;

export function lookupQCode(code: string): NexacroItemInfo | null {
  const normalized = code.trim().toUpperCase();
  const direct = NEXACRO_ITEMS_DB[normalized];
  if (direct) return direct;
  if (!CODE_INDEX) CODE_INDEX = new Map(Object.entries(NEXACRO_ITEMS_DB).map(([k, v]) => [k.toUpperCase(), v]));
  return CODE_INDEX.get(normalized) ?? null;
}
