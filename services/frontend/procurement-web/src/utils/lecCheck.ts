/**
 * LEC check (step 2 of the workflow): is the requisition ready for the monthly appraisal, and who
 * holds it now. Ready = information complete (not waiting for the requestor), the code active
 * (Active Code when it was Stop PO) and a price (a quotation when it had none; urgent ones may go
 * without it).
 */
import type { QuoteState, RequisitionItem } from '../types/requisition';
import { appraisalBlocker, stageOf } from './review';

export type CheckState = 'OK' | 'NOT_NEEDED' | 'NEEDED' | 'WAITING' | 'REFUSED' | 'SKIPPED';
export type Holder = 'REQUESTOR' | 'MASTER_CODE' | 'PURCHASER' | 'LEC';
export type PriceSource = 'QUOTE' | 'REFERENCE' | 'NONE';

export type MissingCheck = 'info' | 'active' | 'activeRefused' | 'price';

export interface LecCheck {
  info: CheckState;
  active: CheckState;
  price: CheckState;
  ready: boolean;
  /** What is still missing (text keys progress.check.missing.<id>). */
  missing: MissingCheck[];
  holder: Holder;
  /** Since when the holder has it (ISO). */
  since: string;
  priceSource: PriceSource;
}

export const READINESS_FILTERS = ['ALL', 'REQUESTOR', 'ACTIVE_CODE', 'QUOTE', 'READY'] as const;
export type ReadinessFilter = (typeof READINESS_FILTERS)[number];

/**
 * The price step a code is at: ASSIGN (no purchaser yet), EMS (RFQ not requested in EMS), MAIL
 * (purchaser not mailed), PRICE (waiting for the price in EMS), DONE.
 */
export type PriceStep = 'ASSIGN' | 'EMS' | 'MAIL' | 'PRICE' | 'DONE';
export function priceStep(q: QuoteState | undefined): PriceStep {
  if (!q || q.status === 'RECEIVED') return 'DONE';
  // Mailed: waiting for the price (also requests recorded before the steps existed).
  if (q.status === 'REQUESTED') return 'PRICE';
  if (!q.purchaser) return 'ASSIGN';
  if (!q.emsRequestedAt) return 'EMS';
  return 'MAIL';
}

/**
 * True when an item at MAIL/PRICE is ready to mail the purchaser (RFQ approved in EMS: UP003/UP004,
 * or not blocked by pending/unapproved RFQ status UP002/UP005).
 */
export function isRfqApprovedForMail(q: QuoteState | undefined): boolean {
  const step = priceStep(q);
  if (step !== 'MAIL' && step !== 'PRICE') return false;
  if (q?.emsStatus === 'UP002' || q?.emsStatus === 'UP005') return false;
  return true;
}
/** Someone else holds the price step: the purchase team asked to assign, or the purchaser asked for the price. */
const priceWaiting = (q: QuoteState | undefined) => {
  const s = priceStep(q);
  return s === 'PRICE' || (s === 'ASSIGN' && Boolean(q?.assignAskedAt));
};

const lastEventAt = (req: RequisitionItem) => {
  const h = req.reviewHistory ?? [];
  return h.length ? h[h.length - 1].at : req.createdAt;
};

export function lecCheck(req: RequisitionItem): LecCheck {
  const waitingRequestor = req.status === 'FEEDBACK_PENDING';
  const info: CheckState = waitingRequestor ? 'WAITING' : 'OK';
  const ac = req.activeCode;
  const active: CheckState = !ac ? 'NOT_NEEDED' : ac.status === 'ACTIVE' ? 'OK' : ac.status === 'REQUESTED' ? 'WAITING' : ac.status === 'REJECTED' ? 'REFUSED' : 'NEEDED';
  const q = req.quote;
  const price: CheckState = !q
    ? 'OK'
    : q.status === 'RECEIVED'
      ? 'OK'
      : req.urgent
        ? 'SKIPPED'
        : priceWaiting(q)
          ? 'WAITING'
          : 'NEEDED';
  const missing: MissingCheck[] = [
    ...(waitingRequestor ? (['info'] as const) : []),
    ...(active === 'NEEDED' || active === 'WAITING' ? (['active'] as const) : active === 'REFUSED' ? (['activeRefused'] as const) : []),
    ...(price === 'NEEDED' || price === 'WAITING' ? (['price'] as const) : []),
  ];
  // Only a requisition at the LEC check can be ready for the appraisal (later steps are past it).
  const ready = stageOf(req) === 'LEC' && !waitingRequestor && appraisalBlocker(req) === null;

  let holder: Holder = 'LEC';
  let since = lastEventAt(req);
  if (waitingRequestor) {
    holder = 'REQUESTOR';
  } else if (ac?.status === 'REQUESTED') {
    holder = 'MASTER_CODE';
    since = ac.requestedAt ?? since;
  } else if (q && priceWaiting(q) && !req.urgent) {
    holder = 'PURCHASER';
    since = (priceStep(q) === 'ASSIGN' ? q.assignAskedAt : q.requestedAt) ?? since;
  }
  const priceSource: PriceSource = q?.status === 'RECEIVED' ? 'QUOTE' : req.estimatedPrice > 0 ? 'REFERENCE' : 'NONE';
  return { info, active, price, ready, missing, holder, since, priceSource };
}

/** Whole days from `since` to `now`. */
export const daysSince = (since: string, now: Date = new Date()) => Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / 86400000));

export function matchesReadiness(c: LecCheck, f: ReadinessFilter): boolean {
  if (f === 'ALL') return true;
  if (f === 'READY') return c.ready;
  if (f === 'REQUESTOR') return c.info === 'WAITING';
  if (f === 'ACTIVE_CODE') return c.active === 'NEEDED' || c.active === 'WAITING' || c.active === 'REFUSED';
  return c.price === 'NEEDED' || c.price === 'WAITING';
}

/** LEC check order: urgent first, then ready, then the longest waiting. */
export function lecCheckOrder(a: RequisitionItem, b: RequisitionItem): number {
  const ca = lecCheck(a);
  const cb = lecCheck(b);
  return Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)) || Number(cb.ready) - Number(ca.ready) || ca.since.localeCompare(cb.since);
}

export type CodeIssue = 'ACTIVE_CODE' | 'QUOTE';

/** Requisitions of one Q-code that share the same problem, handled together. */
export interface CodeGroup {
  itemCode: string;
  title: string;
  unit: string;
  reqs: RequisitionItem[];
  quantity: number;
  /** Still to request (nobody asked yet). */
  toRequest: number;
  /** Asked, waiting for the answer. */
  waiting: number;
  refused: number;
  /** Who was asked (unique). */
  askedFrom: string[];
}

/** Requisitions at the LEC check with the problem, by Q-code: most requisitions first. */
export function codeGroups(reqs: readonly RequisitionItem[], issue: CodeIssue): CodeGroup[] {
  const by = new Map<string, RequisitionItem[]>();
  for (const r of reqs) {
    if (stageOf(r) !== 'LEC') continue;
    const c = lecCheck(r);
    const has = issue === 'ACTIVE_CODE' ? matchesReadiness(c, 'ACTIVE_CODE') : matchesReadiness(c, 'QUOTE');
    if (!has) continue;
    const key = r.itemCode ?? r.code;
    by.set(key, [...(by.get(key) ?? []), r]);
  }
  return [...by.entries()]
    .map(([itemCode, list]) => {
      const st = (r: RequisitionItem) => (issue === 'ACTIVE_CODE' ? r.activeCode?.status : r.quote?.status);
      return {
        itemCode,
        title: list[0].customName || list[0].title,
        unit: list[0].unit,
        reqs: list,
        quantity: list.reduce((n, r) => n + (r.approvedQuantity ?? r.quantity), 0),
        toRequest: list.filter((r) => st(r) === 'NEEDED').length,
        waiting: list.filter((r) => st(r) === 'REQUESTED').length,
        refused: list.filter((r) => st(r) === 'REJECTED').length,
        askedFrom: [...new Set(list.map((r) => (issue === 'ACTIVE_CODE' ? r.activeCode?.contact : r.quote?.purchaser)).filter((v): v is string => Boolean(v)))],
      };
    })
    .sort((a, b) => b.reqs.length - a.reqs.length || a.itemCode.localeCompare(b.itemCode));
}
