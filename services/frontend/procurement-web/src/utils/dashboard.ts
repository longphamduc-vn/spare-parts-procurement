import type { RequisitionItem, RequisitionStatus } from '../types';
import type { UserRole } from '../types/navigation';
import type { NexacroItemInfo } from '../data/nexacroItems';
import { isOpenForReview, stageOf } from './review';
import { isPurchase } from './requisitionPurpose';
import { leaderQueue, reasonGroupOf } from './leaderReview';
import { monthOf, processKey, type SgStore } from './sgTarget';

/** Tab of the requisitions page a dashboard link opens (passed as router state). */
export interface RequisitionsLink {
  perspective: 'ALL' | 'MY_PROCESS' | 'LEC_WORKBENCH' | 'APPRAISAL_PREP' | 'LEADER_SESSION';
  status?: string;
}

export const qtyOf = (r: RequisitionItem) => r.approvedQuantity ?? r.quantity;
export const amountOf = (r: RequisitionItem) => qtyOf(r) * (r.estimatedPrice || 0);

/** Common dashboard filters: "ALL" = no filter. */
export interface DashboardFilter {
  team: string;
  process: string;
}

export const applyFilter = (reqs: readonly RequisitionItem[], f: DashboardFilter) =>
  reqs.filter(
    (r) =>
      r.status !== 'DRAFT' &&
      (f.team === 'ALL' || (r.team ?? '') === f.team) &&
      (f.process === 'ALL' || processKey(r) === f.process),
  );

// ---------- 1. Workflow ----------

export interface WorkflowStep {
  id: string;
  label: string;
  count: number;
  amount: number;
  link: RequisitionsLink;
}

const STEP_DEFS: { id: string; label: string; link: RequisitionsLink; test: (r: RequisitionItem) => boolean }[] = [
  { id: 'LEC', label: 'LEC check', link: { perspective: 'LEC_WORKBENCH' }, test: (r) => isOpenForReview(r.status) && stageOf(r) === 'LEC' },
  { id: 'LEADER', label: 'Leader review', link: { perspective: 'LEADER_SESSION' }, test: (r) => isOpenForReview(r.status) && stageOf(r) === 'LEADER' },
  { id: 'REQUESTOR_CONFIRM', label: 'Requestor confirms', link: { perspective: 'ALL', status: 'REVIEW_PENDING' }, test: (r) => isOpenForReview(r.status) && stageOf(r) === 'REQUESTOR_CONFIRM' },
  { id: 'COST', label: 'Cost team', link: { perspective: 'ALL', status: 'REVIEW_PENDING' }, test: (r) => isOpenForReview(r.status) && (stageOf(r) === 'COST' || stageOf(r) === 'LEC_CONFIRM') },
  { id: 'APPROVED', label: 'Approved, to order', link: { perspective: 'ALL', status: 'APPROVED' }, test: (r) => r.status === 'APPROVED' && isPurchase(r) },
  { id: 'ORDERED', label: 'Ordered', link: { perspective: 'ALL', status: 'ORDERED' }, test: (r) => r.status === 'ORDERED' },
  { id: 'FULFILLED', label: 'Received', link: { perspective: 'ALL', status: 'FULFILLED' }, test: (r) => r.status === 'FULFILLED' },
];

/** Count and amount of the requisitions at each of the 7 steps. */
export function workflowSteps(reqs: readonly RequisitionItem[]): WorkflowStep[] {
  return STEP_DEFS.map(({ test, ...d }) => {
    const at = reqs.filter(test);
    return { ...d, count: at.length, amount: at.reduce((n, r) => n + amountOf(r), 0) };
  });
}

// ---------- 2. My work ----------

export interface WorkItem {
  label: string;
  count: number;
  link: RequisitionsLink;
}

const mine = (r: RequisitionItem, employeeId: string) => r.requestorEmployeeId === employeeId || r.requestedBy.startsWith(employeeId);

/** What waits for the current user, by role. */
export function myWork(reqs: readonly RequisitionItem[], role: UserRole, employeeId: string): WorkItem[] {
  const n = (f: (r: RequisitionItem) => boolean) => reqs.filter(f).length;
  if (role === 'APPROVER' || role === 'ADMIN') {
    const queue = leaderQueue(reqs);
    return [
      { label: 'Waiting for LEC check', count: n((r) => r.status === 'SUBMITTED' || r.status === 'PENDING'), link: { perspective: 'LEC_WORKBENCH' } },
      { label: 'Price waiting', count: n((r) => isOpenForReview(r.status) && !!r.quote && r.quote.status !== 'RECEIVED'), link: { perspective: 'LEC_WORKBENCH' } },
      { label: 'Reason group missing', count: queue.filter((r) => !r.reasonGroup).length, link: { perspective: 'APPRAISAL_PREP' } },
      { label: 'Ready for leader review', count: queue.length, link: { perspective: 'LEADER_SESSION' } },
    ];
  }
  if (role === 'REQUESTOR') {
    return [
      { label: 'Feedback needed from me', count: n((r) => mine(r, employeeId) && r.status === 'FEEDBACK_PENDING'), link: { perspective: 'MY_PROCESS', status: 'FEEDBACK_PENDING' } },
      { label: 'To confirm', count: n((r) => mine(r, employeeId) && isOpenForReview(r.status) && stageOf(r) === 'REQUESTOR_CONFIRM'), link: { perspective: 'MY_PROCESS' } },
      { label: 'My open requisitions', count: n((r) => mine(r, employeeId) && isOpenForReview(r.status)), link: { perspective: 'MY_PROCESS' } },
    ];
  }
  return [
    { label: 'Over purchases', count: n((r) => !!r.overPurchase), link: { perspective: 'ALL' } },
    { label: 'Rejected', count: n((r) => r.status === 'REJECTED'), link: { perspective: 'ALL', status: 'REJECTED' } },
  ];
}

// ---------- 5. Spend by reason group ----------

export interface GroupSpendRow {
  group: string;
  count: number;
  amount: number;
  overAmount: number;
}

const SPENT: readonly RequisitionStatus[] = ['APPROVED', 'ORDERED', 'FULFILLED'];
// A quote-only requisition is never spend, however far its review went.
const isSpent = (r: RequisitionItem) => isPurchase(r) && (SPENT.includes(r.status) || (isOpenForReview(r.status) && stageOf(r) !== 'LEC'));

/** Spend of the month(s) (approved or past the LEC check) by LEC's reason group, largest first. */
export function spendByGroup(reqs: readonly RequisitionItem[], months: string | readonly string[]): GroupSpendRow[] {
  const inRange = new Set(typeof months === 'string' ? [months] : months);
  const by = new Map<string, GroupSpendRow>();
  for (const r of reqs) {
    if (!isSpent(r) || !inRange.has(monthOf(r.createdAt))) continue;
    const g = reasonGroupOf(r);
    const row = by.get(g) ?? { group: g, count: 0, amount: 0, overAmount: 0 };
    row.count++;
    row.amount += amountOf(r);
    if (r.overPurchase) row.overAmount += amountOf(r);
    by.set(g, row);
  }
  return [...by.values()].sort((a, b) => b.amount - a.amount);
}

// ---------- 9. Months ----------

export interface MonthRow {
  month: string;
  count: number;
  registered: number;
  approved: number;
  ordered: number;
  received: number;
  /** Sum of the team targets (filtered team or all teams); null when none is set. */
  target: number | null;
  overCount: number;
  rejectCount: number;
  overPct: number;
  rejectPct: number;
}

/** The `n` months ending with `last` (YYYY-MM), oldest first. */
export function lastMonths(last: string, n = 12): string[] {
  const [y, m] = last.split('-').map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

/** Purchase requisitions registered in each month and how far they went (by registration month). */
export function monthlyOverview(reqs: readonly RequisitionItem[], months: readonly string[], sg: SgStore, team: string): MonthRow[] {
  return months.map((month) => {
    const rs = reqs.filter((r) => isPurchase(r) && monthOf(r.createdAt) === month);
    const sum = (f: (r: RequisitionItem) => boolean) => rs.filter(f).reduce((n, r) => n + amountOf(r), 0);
    const targets = Object.entries(sg[month] ?? {})
      .filter(([t]) => team === 'ALL' || t === team)
      .map(([, m]) => m.teamTarget)
      .filter((t): t is number => t !== null);
    const pct = (k: number) => (rs.length ? Math.round((k / rs.length) * 100) : 0);
    const overCount = rs.filter((r) => r.overPurchase).length;
    const rejectCount = rs.filter((r) => r.status === 'REJECTED').length;
    return {
      month,
      count: rs.length,
      registered: sum(() => true),
      approved: sum((r) => SPENT.includes(r.status)),
      ordered: sum((r) => r.status === 'ORDERED' || r.status === 'FULFILLED'),
      received: sum((r) => r.status === 'FULFILLED'),
      target: targets.length ? targets.reduce((a, b) => a + b, 0) : null,
      overCount,
      rejectCount,
      overPct: pct(overCount),
      rejectPct: pct(rejectCount),
    };
  });
}

/** Total of the months (the year): amounts and counts summed, target summed over the months that have one. */
export function totalOfMonths(rows: readonly MonthRow[]): MonthRow {
  const sum = (f: (r: MonthRow) => number) => rows.reduce((n, r) => n + f(r), 0);
  const count = sum((r) => r.count);
  const targets = rows.filter((r) => r.target !== null);
  const overCount = sum((r) => r.overCount);
  const rejectCount = sum((r) => r.rejectCount);
  return {
    month: rows.length ? `${rows[0].month}..${rows[rows.length - 1].month}` : '',
    count,
    registered: sum((r) => r.registered),
    approved: sum((r) => r.approved),
    ordered: sum((r) => r.ordered),
    received: sum((r) => r.received),
    target: targets.length ? targets.reduce((n, r) => n + (r.target as number), 0) : null,
    overCount,
    rejectCount,
    overPct: count ? Math.round((overCount / count) * 100) : 0,
    rejectPct: count ? Math.round((rejectCount / count) * 100) : 0,
  };
}

// ---------- 10. Stock of codes with open requisitions ----------

export interface StockRow {
  code: string;
  name: string;
  demand: number;
  requisitions: number;
  onhand: number;
  available: number;
  wh2: number;
  onOrder: number;
  /** Available stock plus WH2 covers the open demand. */
  coverable: boolean;
}

const OPEN_DEMAND: readonly RequisitionStatus[] = ['SUBMITTED', 'PENDING', 'UNDER_REVIEW', 'FEEDBACK_PENDING', 'APPROVED'];

/** One row per code with open requisitions (not yet ordered); stock-coverable codes first. */
export function stockOfOpenCodes(reqs: readonly RequisitionItem[], lookup: (code: string) => NexacroItemInfo | null): StockRow[] {
  const by = new Map<string, StockRow>();
  for (const r of reqs) {
    const code = r.itemCode || r.code;
    if (!OPEN_DEMAND.includes(r.status) || !isPurchase(r) || !code) continue;
    let row = by.get(code);
    if (!row) {
      const it = lookup(code);
      if (!it) continue;
      row = {
        code,
        name: r.title,
        demand: 0,
        requisitions: 0,
        onhand: it.onhand_qty || 0,
        available: it.available_qty || 0,
        wh2: it.transfer_qty || 0,
        onOrder: it.po_remained_qty || 0,
        coverable: false,
      };
      by.set(code, row);
    }
    row.demand += r.quantity;
    row.requisitions++;
  }
  const rows = [...by.values()].map((s) => ({ ...s, coverable: s.demand > 0 && s.available + s.wh2 >= s.demand }));
  return rows.sort((a, b) => Number(b.coverable) - Number(a.coverable) || b.demand - a.demand);
}

// ---------- 11. Purchase vs stock issue ----------

/** Quantity issued from stock (xuất kho) for a code in a month. */
export interface StockIssue {
  month: string;
  code: string;
  process: string;
  team: string;
  qty: number;
}

export interface PurchaseIssueRow {
  key: string;
  purchased: number;
  issued: number;
}

/** Purchased (ordered or received) vs issued quantities by month. */
export function purchaseVsIssueByMonth(reqs: readonly RequisitionItem[], issues: readonly StockIssue[], months: readonly string[]): PurchaseIssueRow[] {
  return months.map((m) => ({
    key: m,
    purchased: reqs.filter((r) => (r.status === 'ORDERED' || r.status === 'FULFILLED') && monthOf(r.createdAt) === m).reduce((n, r) => n + qtyOf(r), 0),
    issued: issues.filter((i) => i.month === m).reduce((n, i) => n + i.qty, 0),
  }));
}

/** Purchased vs issued over the given months by code (or process), largest gap first. */
export function purchaseVsIssueBy(
  reqs: readonly RequisitionItem[],
  issues: readonly StockIssue[],
  months: readonly string[],
  by: 'code' | 'process',
): PurchaseIssueRow[] {
  const inRange = new Set(months);
  const rows = new Map<string, PurchaseIssueRow>();
  const get = (key: string) => rows.get(key) ?? rows.set(key, { key, purchased: 0, issued: 0 }).get(key)!;
  for (const r of reqs) {
    if ((r.status === 'ORDERED' || r.status === 'FULFILLED') && inRange.has(monthOf(r.createdAt)))
      get(by === 'code' ? r.itemCode || r.code : processKey(r)).purchased += qtyOf(r);
  }
  for (const i of issues) if (inRange.has(i.month)) get(by === 'code' ? i.code : i.process).issued += i.qty;
  return [...rows.values()].sort((a, b) => b.purchased - b.issued - (a.purchased - a.issued));
}

// ---------- 12. Period & chart helpers ----------

/** Returns the latest month (lexicographically greatest) in `months` that has at least one requisition, or `fallback` if none exist. */
export function latestMonthWithData(reqs: readonly RequisitionItem[], months: readonly string[], fallback: string): string {
  const allowed = new Set(months);
  let latest = '';
  for (const r of reqs) {
    const m = monthOf(r.createdAt);
    if (allowed.has(m) && m > latest) latest = m;
  }
  return latest || fallback;
}

/** Sorted unique team names from `teams` and `sg[m]` across all `months`, or `[teamFilter]` when filtered to one team. */
export function sgTeamsInPeriod(teams: readonly string[], sg: SgStore, months: readonly string[], teamFilter: string): string[] {
  if (teamFilter !== 'ALL') return [teamFilter];
  const all = new Set<string>(teams);
  for (const m of months) {
    for (const t of Object.keys(sg[m] ?? {})) all.add(t);
  }
  return [...all].sort();
}

/** Splits target points into contiguous non-null segments so polylines break across missing (`null`) targets. */
export function splitTargetSegments(points: readonly { x: number; v: number | null }[]): Array<Array<{ x: number; v: number }>> {
  const segments: Array<Array<{ x: number; v: number }>> = [];
  let current: Array<{ x: number; v: number }> = [];
  for (const p of points) {
    if (p.v !== null) {
      current.push({ x: p.x, v: p.v });
    } else if (current.length) {
      segments.push(current);
      current = [];
    }
  }
  if (current.length) segments.push(current);
  return segments;
}
