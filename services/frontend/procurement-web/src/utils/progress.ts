import type { RequisitionPo } from '../services/emsPoApi';
import type { RequisitionItem, RequisitionStatus } from '../types/requisition';
import { isQuoteOnly } from './requisitionPurpose';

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
 * review -> PO -> shipping -> receiving. The PO line counts only once the review is done.
 */
export function deriveStages(req: RequisitionItem, po?: RequisitionPo | null, today = new Date()): Stage[] {
  const todayIso = today.toISOString().slice(0, 10);
  const rejected = req.status === 'REJECTED' || req.status === 'WITHDRAWN';
  const reviewed = REVIEW_DONE.includes(req.status);
  const line = reviewed ? po?.line ?? null : null;
  const poCancelled = Boolean(line?.po_cancel);
  const hasPo =
    reviewed &&
    !isQuoteOnly(req) &&
    !poCancelled &&
    (Boolean(line?.po_no) || req.status === 'ORDERED' || req.status === 'FULFILLED');
  const allocated = line ? po?.allocated_qty ?? 0 : 0;
  const received = hasPo && (req.status === 'FULFILLED' || (allocated > 0 && allocated >= (req.approvedQuantity ?? req.quantity)));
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
      date: line?.po_date || undefined,
      detail: line ? line.po_no || line.prv_status : undefined,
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
      date: line?.receiving_date || req.eta,
      detail: line?.receiving_date ? `${allocated} received` : req.eta ? 'ETA' : undefined,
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

/**
 * Dates a new cart line starts with, so a buyer only adjusts them: needed by the earliest arrival
 * (today + lead time), used from that day for one month. No lead time, no guess.
 */
export function leadTimeDates(
  leadTimeDays: number | undefined,
  today = new Date(),
): { neededBy: string; usageStart: string; usageEnd: string } | Record<string, never> {
  if (leadTimeDays === undefined || leadTimeDays < 0) return {};
  const arrival = new Date(today.getTime() + leadTimeDays * 86400000);
  const end = new Date(arrival);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { neededBy: iso(arrival), usageStart: iso(arrival), usageEnd: iso(end) };
}

type DatedLine = { itemCode: string; purpose?: string; neededBy?: string; usageStart?: string; usageEnd?: string };

/** Purchase lines with no date at all (added before prefilling, or from an entry without dates) get the lead-time dates. */
export function withLeadTimeDates<T extends DatedLine>(lines: T[], leadTimeFor: (code: string) => number | undefined, today = new Date()): T[] {
  const blank = (l: T) => l.purpose !== 'QUOTE_ONLY' && !l.neededBy && !l.usageStart && !l.usageEnd && leadTimeFor(l.itemCode) !== undefined;
  return lines.some(blank) ? lines.map((l) => (blank(l) ? { ...l, ...leadTimeDates(leadTimeFor(l.itemCode), today) } : l)) : lines;
}
