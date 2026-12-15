import type { RequisitionItem, RequisitionStatus } from '../types/requisition';
import { isQuoteOnly } from './requisitionPurpose';

/** PO request progress read from EMS (buy_review spare_parts.po_request.retrieve, ds_param). */
export interface EmsPoProgress {
  prvNo: string;
  prvStatus: string;
  prvStatusCode: string;
  item: string;
  requestQty?: number;
  poNo?: string;
  poDate?: string;
  poQty?: number;
  receivingQty?: number;
  receivingDate?: string;
  deliveryConfirmDate?: string;
  scheduledUseDate?: string;
  realLeadTimeDays?: number;
  poCancelled: boolean;
  reviewerName?: string;
  delayReason?: string;
}

/** EMS dates come as YYYYMMDD or YYYYMMDDhhmmss...; returns YYYY-MM-DD or undefined. */
export function emsDate(raw: unknown): string | undefined {
  const s = String(raw ?? '').trim();
  const m = s.match(/^(\d{4})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}

function num(raw: unknown): number | undefined {
  const s = String(raw ?? '').trim();
  if (s === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function str(raw: unknown): string | undefined {
  const s = String(raw ?? '').trim();
  return s === '' ? undefined : s;
}

interface NexacroJsonDataset {
  cols: string[];
  rows: unknown[][];
}

/**
 * Parse the JSON form of an EMS response. Returns one entry per ds_param row.
 * Throws with the EMS error message when errorCode is negative.
 */
export function parseEmsPoRequest(payload: {
  params?: Record<string, string>;
  datasets?: Record<string, NexacroJsonDataset>;
}): EmsPoProgress[] {
  const code = Number(payload.params?.ErrorCode ?? payload.params?.errorCode ?? 0);
  if (code < 0) throw new Error(payload.params?.errorMsg || payload.params?.ErrorMsg || `EMS error ${code}`);
  const ds = payload.datasets?.ds_param;
  if (!ds) return [];
  return ds.rows.map((row) => {
    const r = Object.fromEntries(ds.cols.map((c, i) => [c, row[i]]));
    return {
      prvNo: String(r.prvNo ?? ''),
      prvStatus: String(r.prvStatus ?? ''),
      prvStatusCode: String(r.prvStatusCode ?? ''),
      item: String(r.item ?? ''),
      requestQty: num(r.requestQty),
      poNo: str(r.poNo),
      poDate: emsDate(r.poDate),
      poQty: num(r.poQty),
      receivingQty: num(r.receivingQty),
      receivingDate: emsDate(r.receivingDate),
      deliveryConfirmDate: emsDate(r.deliveryConfirmDate),
      scheduledUseDate: emsDate(r.scheduledUseDate),
      realLeadTimeDays: num(r.realLeadTime),
      poCancelled: String(r.poCancelFlag ?? '').toUpperCase() === 'Y',
      reviewerName: str(r.reviewerName),
      delayReason: str(r.delayReasonName),
    };
  });
}

export type StageKey = 'SUBMITTED' | 'REVIEWED' | 'PO' | 'SHIPPED' | 'RECEIVED';
export type StageState = 'done' | 'current' | 'todo' | 'failed';

export interface Stage {
  key: StageKey;
  label: string;
  /** Label shown when this stage is the active waiting step (state === 'current'). */
  pendingLabel?: string;
  state: StageState;
  date?: string;
  detail?: string;
}

const REVIEW_DONE: readonly RequisitionStatus[] = ['APPROVED', 'ORDERED', 'FULFILLED', 'QUOTED'];

/**
 * Five-step timeline. Each step requires the previous milestones to be reached:
 * review -> PO -> shipping -> receiving. Unlinked EMS data (different PRV or
 * before review completion) never advances PO/shipping/receiving on its own.
 */
export function deriveStages(req: RequisitionItem, ems?: EmsPoProgress | null, today = new Date()): Stage[] {
  const todayIso = today.toISOString().slice(0, 10);
  const rejected = req.status === 'REJECTED' || req.status === 'WITHDRAWN';
  const reviewed = REVIEW_DONE.includes(req.status);
  const matchedEms =
    reviewed && ems && (!req.emsPrvNo || !ems.prvNo || ems.prvNo === req.emsPrvNo) ? ems : null;
  const poCancelled = Boolean(matchedEms?.poCancelled);
  const hasPo =
    reviewed &&
    !isQuoteOnly(req) &&
    !poCancelled &&
    (Boolean(matchedEms?.poNo) || req.status === 'ORDERED' || req.status === 'FULFILLED');
  const received =
    hasPo &&
    (req.status === 'FULFILLED' ||
      (matchedEms?.receivingQty !== undefined &&
        matchedEms.receivingQty >= (matchedEms.poQty ?? matchedEms.requestQty ?? req.quantity)));
  const shipped = hasPo && (received || Boolean(req.etd && req.etd <= todayIso));

  const flags = [true, reviewed, hasPo, shipped, received];
  const firstOpen = flags.indexOf(false);

  const stages: Stage[] = [
    { key: 'SUBMITTED', label: 'Submitted', pendingLabel: 'Submitting', state: 'todo', date: req.createdAt.slice(0, 10) },
    {
      key: 'REVIEWED',
      label: req.status === 'REJECTED' ? 'Rejected' : req.status === 'WITHDRAWN' ? 'Withdrawn' : 'Reviewed',
      pendingLabel: 'In review',
      state: 'todo',
      date: req.reviewedAt?.slice(0, 10),
      detail: req.reviewerName,
    },
    {
      key: 'PO',
      label: poCancelled ? 'PO cancelled' : 'PO issued',
      pendingLabel: 'Waiting for PO',
      state: 'todo',
      date: matchedEms?.poDate,
      detail: matchedEms?.poNo ?? (matchedEms ? matchedEms.prvStatus : undefined),
    },
    {
      key: 'SHIPPED',
      label: 'Shipped',
      pendingLabel: 'Waiting for dispatch',
      state: 'todo',
      date: req.etd,
      detail: req.etd ? 'ETD' : undefined,
    },
    {
      key: 'RECEIVED',
      label: 'Received',
      pendingLabel: 'Awaiting receipt',
      state: 'todo',
      date: matchedEms?.receivingDate ?? req.eta,
      detail: matchedEms?.receivingDate ? `${matchedEms.receivingQty ?? ''} received` : req.eta ? 'ETA' : undefined,
    },
  ];

  stages.forEach((s, i) => {
    if (flags[i]) s.state = 'done';
    else if (i === firstOpen) s.state = rejected || poCancelled ? 'failed' : 'current';
  });
  return stages;
}

export interface ProgressStatusInfo {
  labelKey?: string;
  defaultLabel: string;
  tone: 'failed' | 'warning' | 'active' | 'done' | 'neutral';
}

const CURRENT_STAGE_KEY: Partial<Record<StageKey, string>> = {
  PO: 'progress.waitingForPo',
  SHIPPED: 'progress.waitingForDispatch',
  RECEIVED: 'progress.awaitingReceipt',
};

/** Accurate short status for table/header display: distinguishes waiting from completed. */
export function progressStatusInfo(
  req: RequisitionItem,
  stages: Stage[],
  reviewPos?: string,
): ProgressStatusInfo {
  if (reviewPos) {
    return {
      defaultLabel: reviewPos,
      tone: req.status === 'FEEDBACK_PENDING' ? 'warning' : 'active',
    };
  }
  // A quote-only requisition ends with its price, never with a PO.
  if (isQuoteOnly(req) && req.status === 'QUOTED') return { labelKey: 'progress.quotedCheck', defaultLabel: 'Quoted ✓', tone: 'done' };
  if (isQuoteOnly(req) && req.status === 'APPROVED') return { labelKey: 'progress.waitingForQuote', defaultLabel: 'Waiting for the price', tone: 'active' };
  const failed = stages.find((s) => s.state === 'failed');
  if (failed) {
    return { defaultLabel: failed.label, tone: 'failed' };
  }
  const current = stages.find((s) => s.state === 'current');
  if (current) {
    return {
      labelKey: CURRENT_STAGE_KEY[current.key],
      defaultLabel: current.pendingLabel ?? current.label,
      tone: 'active',
    };
  }
  if (req.status === 'FULFILLED' || stages.every((s) => s.state === 'done')) {
    return { labelKey: 'progress.receivedCheck', defaultLabel: 'Received ✓', tone: 'done' };
  }
  return { defaultLabel: req.status, tone: 'neutral' };
}

/** The plan in force: LEC's re-schedule when present, otherwise the engineer's plan. */
export function effectiveUsagePlan(req: RequisitionItem): { start?: string; end?: string; replanned: boolean } {
  if (req.replannedUsageStart || req.replannedUsageEnd) {
    return { start: req.replannedUsageStart ?? req.usageStart, end: req.replannedUsageEnd ?? req.usageEnd, replanned: true };
  }
  return { start: req.usageStart, end: req.usageEnd, replanned: false };
}

export type DeliveryRisk = 'LATE' | 'TIGHT' | 'OK' | 'UNKNOWN';

/** Compare ETA with the usage start: LATE after it, TIGHT within `marginDays` before it. */
export function deliveryRisk(req: RequisitionItem, marginDays = 2): DeliveryRisk {
  const { start } = effectiveUsagePlan(req);
  if (!start || !req.eta || isQuoteOnly(req) || req.status === 'FULFILLED' || req.status === 'REJECTED' || req.status === 'WITHDRAWN') return 'UNKNOWN';
  const slack = (Date.parse(start) - Date.parse(req.eta)) / 86400000;
  if (slack < 0) return 'LATE';
  if (slack < marginDays) return 'TIGHT';
  return 'OK';
}

export interface UsagePlanIssue {
  level: 'BLOCK' | 'WARN';
  message: string;
  /** Translation key and values of the message. */
  key?: string;
  vars?: Record<string, string | number>;
}

/**
 * Validate a usage plan against today and the code's lead time.
 * Missing dates and end-before-start block; a start inside the lead time warns.
 */
export function checkUsagePlan(
  start: string | undefined,
  end: string | undefined,
  leadTimeDays: number | undefined,
  today = new Date(),
): UsagePlanIssue[] {
  const issues: UsagePlanIssue[] = [];
  if (!start || !end) {
    issues.push({ level: 'BLOCK', message: 'Usage plan start and end are required', key: 'purchasePrep.issue.usageRequired' });
    return issues;
  }
  if (end < start) issues.push({ level: 'BLOCK', message: 'Usage end is before usage start', key: 'purchasePrep.issue.usageOrder' });
  if (leadTimeDays !== undefined && leadTimeDays > 0) {
    const earliest = new Date(today.getTime() + leadTimeDays * 86400000).toISOString().slice(0, 10);
    if (start < earliest) {
      issues.push({ level: 'WARN', message: `Lead time ${leadTimeDays}d: earliest arrival ${earliest}`, key: 'purchasePrep.issue.leadTime', vars: { days: leadTimeDays, date: earliest } });
    }
  }
  return issues;
}
