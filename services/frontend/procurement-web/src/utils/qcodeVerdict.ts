/**
 * Verdict of a Q-code for the Q-Code Verification & Interlock Engine screen (/qcode-lookup).
 *
 * Classification:
 * - BLOCKED: stop_po = true AND stop_po_reason != "Unused code for 2 years"
 * - WARNING: stop_po = true ("Unused code for 2 years"), any price status but UP001,
 *   aging, transfer, wait_repair, po_opt_target, quality_mgt_target, disuse, step_errors, stale (>7d).
 *   (red_flag is ignored.)
 * - OK (Purchase): UP001 (Price Registration), stop_po = false, and no warnings.
 */
import type { NexacroItemInfo } from '../data/nexacroItems';
import type { ItemStatus } from '../services/itemsApi';

export type Verdict = 'OK' | 'WARNING' | 'BLOCKED' | 'UNCHECKED';
export type VerdictReason =
  | 'STOP_PO'
  | 'STOP_PO_UNUSED'
  | 'NO_PRICE'
  | 'UP002'
  | 'UP003'
  | 'UP004'
  | 'AGING'
  | 'TRANSFER'
  | 'WAIT_REPAIR'
  | 'PO_OPT_TARGET'
  | 'QUALITY_MGT_TARGET'
  | 'DISUSE'
  | 'RED_FLAG'
  | 'STEP_ERROR'
  | 'STALE';

export const VERDICT_ORDER: Verdict[] = ['BLOCKED', 'WARNING', 'UNCHECKED', 'OK'];

const DAY_MS = 24 * 60 * 60 * 1000;
/** EMS status older than this is a warning. */
export const STATUS_STALE_DAYS = 7;
/** item-detail detail (vendor, on-order quantities) older than this is shown greyed. */
export const DETAIL_STALE_DAYS = 30;

export interface VerdictResult {
  verdict: Verdict;
  reasons: VerdictReason[];
}

function ageDays(at: string | null | undefined, now: Date): number | null {
  if (!at) return null;
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return null;
  return (now.getTime() - ms) / DAY_MS;
}

/** EMS price status of a registered price: the only status with a usable price, i.e. one that can be bought. */
export const PRICE_REGISTERED = 'UP001';

export function hasPrice(code: string | null | undefined): boolean {
  return (code ?? '').trim() === PRICE_REGISTERED;
}

/** True for every price status but UP001 (RFQ requested / in progress / complete, none, unknown). */
export function hasNoPrice(st: Pick<ItemStatus, 'unit_price_status_code'>): boolean {
  return !hasPrice(st.unit_price_status_code);
}

/** RFQ statuses keep their own reason (they say how far the quotation is); the rest is NO_PRICE. */
function priceReason(code: string | null | undefined): VerdictReason | null {
  if (hasPrice(code)) return null;
  const c = (code ?? '').trim();
  return c === 'UP002' || c === 'UP003' || c === 'UP004' ? c : 'NO_PRICE';
}

export function isUnusedStopReason(reason: string | null | undefined): boolean {
  return (reason ?? '').trim().toLowerCase() === 'unused code for 2 years';
}

/** Verdict from the stored EMS status (SSO mode). `status` absent = never checked. */
export function verdictFromStatus(status: ItemStatus | null | undefined, now: Date = new Date()): VerdictResult {
  if (!status || !status.checked_at) return { verdict: 'UNCHECKED', reasons: [] };
  const reasons: VerdictReason[] = [];
  let blocked = false;
  if (status.stop_po) {
    if (isUnusedStopReason(status.stop_po_reason)) {
      reasons.push('STOP_PO_UNUSED');
    } else {
      reasons.push('STOP_PO');
      blocked = true;
    }
  }
  const price = priceReason(status.unit_price_status_code);
  if (price) reasons.push(price);
  if (status.aging) reasons.push('AGING');
  if (status.transfer) reasons.push('TRANSFER');
  if (status.wait_repair) reasons.push('WAIT_REPAIR');
  if (status.po_opt_target) reasons.push('PO_OPT_TARGET');
  if (status.quality_mgt_target) reasons.push('QUALITY_MGT_TARGET');
  if (status.disuse) reasons.push('DISUSE');
  if (Object.values(status.step_errors ?? {}).some(Boolean)) reasons.push('STEP_ERROR');
  const age = ageDays(status.checked_at, now);
  if (age !== null && age > STATUS_STALE_DAYS) reasons.push('STALE');
  if (blocked) return { verdict: 'BLOCKED', reasons };
  return { verdict: reasons.length > 0 ? 'WARNING' : 'OK', reasons };
}

/** Verdict from the sample item (demo mode, no EMS status). */
export function verdictFromItem(item: NexacroItemInfo): VerdictResult {
  const reasons: VerdictReason[] = [];
  let blocked = false;
  if (item.interlock_stop_po) {
    if (isUnusedStopReason(item.stop_po_detail_reason)) {
      reasons.push('STOP_PO_UNUSED');
    } else {
      reasons.push('STOP_PO');
      blocked = true;
    }
  }
  const price = priceReason(item.unit_price_status_code);
  if (price) reasons.push(price);
  if (item.interlock_aging) reasons.push('AGING');
  if (item.interlock_transfer) reasons.push('TRANSFER');
  if (item.interlock_wait_repair) reasons.push('WAIT_REPAIR');
  if (item.interlock_po_opt_target) reasons.push('PO_OPT_TARGET');
  if (item.interlock_qlty_mgt_target) reasons.push('QUALITY_MGT_TARGET');
  if (item.interlock_disuse) reasons.push('DISUSE');
  if (blocked) return { verdict: 'BLOCKED', reasons };
  return { verdict: reasons.length > 0 ? 'WARNING' : 'OK', reasons };
}

export function verdictOf(
  item: NexacroItemInfo,
  status: ItemStatus | null | undefined,
  ssoMode: boolean,
  now: Date = new Date(),
): VerdictResult {
  return ssoMode ? verdictFromStatus(status, now) : verdictFromItem(item);
}

export type DetailFreshness = 'NONE' | 'FRESH' | 'STALE';

/** How fresh the item-detail detail values (vendor, request / PO quantities) are. */
export function detailFreshness(detailCheckedAt: string | null | undefined, now: Date = new Date()): DetailFreshness {
  const age = ageDays(detailCheckedAt, now);
  if (age === null) return 'NONE';
  return age > DETAIL_STALE_DAYS ? 'STALE' : 'FRESH';
}
