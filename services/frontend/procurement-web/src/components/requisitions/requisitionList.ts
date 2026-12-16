import type { RequisitionItem, RequisitionStatus } from '../../types';
import { isAnyProcess } from '../../utils/masterData';
import { isRfqApprovedForMail, priceStep } from '../../utils/lecCheck';
import { isUnusedStopReason } from '../../utils/qcodeVerdict';

/** LEC_WORKBENCH = LEC check (step 2); APPRAISAL_PREP = preparing the monthly appraisal (step 3); LEADER_SESSION = the appraisal (step 4); APPRAISAL = Cost review; PO_REQUEST = approved, waiting for EMS PO request. */
export type Perspective = 'ALL' | 'MY_PROCESS' | 'LEC_WORKBENCH' | 'APPRAISAL_PREP' | 'LEADER_SESSION' | 'APPRAISAL' | 'PO_REQUEST';

export type PriceStage = 'ALL' | 'ASSIGN' | 'EMS' | 'MAIL';
export type PriceSubFilter = 'ALL' | 'NOT_ASSIGNED' | 'ASK_ASSIGN' | 'EMS' | 'EMS_PENDING' | 'MAIL' | 'PRICE';
export type ActiveCodeSubFilter = 'ALL' | 'UNUSED_2Y' | 'OTHER';
export type ActiveCodeStateFilter = 'ALL' | 'NEEDED' | 'WAITING';

export const PRICE_STAGES: { id: PriceStage; subs: Exclude<PriceSubFilter, 'ALL'>[] }[] = [
  { id: 'ALL', subs: [] },
  { id: 'ASSIGN', subs: ['NOT_ASSIGNED', 'ASK_ASSIGN'] },
  { id: 'EMS', subs: ['EMS', 'EMS_PENDING'] },
  { id: 'MAIL', subs: ['MAIL', 'PRICE'] },
];

export function matchesPriceStage(r: RequisitionItem, stage: PriceStage): boolean {
  if (stage === 'ALL') return true;
  const def = PRICE_STAGES.find((s) => s.id === stage);
  return def ? def.subs.some((sub) => matchesPriceSub(r, sub)) : true;
}

/** Stop PO reason filter chips under the Active Code filter. */
export const ACTIVE_CODE_SUB_FILTERS: { id: ActiveCodeSubFilter }[] = [
  { id: 'ALL' },
  { id: 'UNUSED_2Y' },
  { id: 'OTHER' },
];
export function matchesActiveCodeSub(reason: string | undefined, sub: ActiveCodeSubFilter): boolean {
  if (sub === 'ALL') return true;
  const unused = isUnusedStopReason(reason);
  return sub === 'UNUSED_2Y' ? unused : !unused;
}

/** Sent / unsent filter chips under the Active Code filter. */
export const ACTIVE_CODE_STATE_FILTERS: { id: Exclude<ActiveCodeStateFilter, 'ALL'> }[] = [
  { id: 'NEEDED' },
  { id: 'WAITING' },
];
export function matchesActiveCodeState(r: RequisitionItem, sub: ActiveCodeStateFilter): boolean {
  if (sub === 'ALL') return true;
  return r.activeCode?.status === (sub === 'WAITING' ? 'REQUESTED' : 'NEEDED');
}

/** The steps of getting a price, as chips under the LEC check's Price filter. */
export const PRICE_SUB_FILTERS: { id: PriceSubFilter }[] = [
  { id: 'ALL' },
  { id: 'NOT_ASSIGNED' },
  { id: 'ASK_ASSIGN' },
  { id: 'EMS' },
  { id: 'EMS_PENDING' },
  { id: 'MAIL' },
  { id: 'PRICE' },
];
export function matchesPriceSub(r: RequisitionItem, sub: PriceSubFilter): boolean {
  if (sub === 'ALL') return true;
  const q = r.quote;
  const step = priceStep(q);
  if (sub === 'NOT_ASSIGNED') return step === 'ASSIGN' && !q?.assignAskedAt;
  if (sub === 'ASK_ASSIGN') return step === 'ASSIGN' && Boolean(q?.assignAskedAt);
  if (sub === 'EMS') return step === 'EMS';
  if (sub === 'EMS_PENDING') return step === 'MAIL' && !isRfqApprovedForMail(q);
  if (sub === 'MAIL') return step === 'MAIL' && isRfqApprovedForMail(q);
  return step === 'PRICE';
}

export const DONE_STATUSES: readonly RequisitionStatus[] = ['APPROVED', 'ORDERED', 'FULFILLED', 'QUOTED'];

export const STATUS_FILTERS: { id: string }[] = [
  { id: 'ALL' },
  { id: 'REVIEW_PENDING' },
  { id: 'FEEDBACK_PENDING' },
  { id: 'APPROVED' },
  { id: 'ORDERED' },
  { id: 'FULFILLED' },
  { id: 'QUOTED' },
  { id: 'REJECTED' },
  { id: 'WITHDRAWN' },
];

/** Status chips scoped to each tab so irrelevant statuses never clutter the list. */
const OPEN_STATUS_FILTERS = new Set(['ALL', 'REVIEW_PENDING', 'FEEDBACK_PENDING']);
const APPRAISAL_STATUS_FILTERS = new Set(['ALL', 'REVIEW_PENDING', 'FEEDBACK_PENDING', 'APPROVED', 'REJECTED']);
export const statusFiltersFor = (p: Perspective) => {
  if (p === 'LEC_WORKBENCH' || p === 'APPRAISAL_PREP') return STATUS_FILTERS.filter((f) => OPEN_STATUS_FILTERS.has(f.id));
  if (p === 'APPRAISAL') return STATUS_FILTERS.filter((f) => APPRAISAL_STATUS_FILTERS.has(f.id));
  if (p === 'PO_REQUEST') return [];
  return STATUS_FILTERS;
};

const isInReview = (s: RequisitionStatus) => s === 'SUBMITTED' || s === 'PENDING' || s === 'UNDER_REVIEW';
export const matchesStatusFilter = (s: RequisitionStatus, filter: string) =>
  filter === 'ALL' || (filter === 'REVIEW_PENDING' ? isInReview(s) : s === filter);
export const dash = (v?: string | number | null) => (v === undefined || v === null || v === '' ? '—' : String(v));
export const linesOfReq = (r: RequisitionItem) => (r.machineLines?.length ? r.machineLines : r.machineLine ? [r.machineLine] : []);
export const processText = (p: string | undefined, t: (key: string) => string) => (!p ? '—' : isAnyProcess(p) ? t('reviewList.anyProcess') : p);
export const monthLabel = (key?: string) => {
  if (!key || !/^\d{4}-\d{2}$/.test(key)) return key ?? '';
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
};
export const money = (v: number) => `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export type RequisitionSortField = 'code' | 'item' | 'qty' | 'amount';

const sortValue = (r: RequisitionItem, field: RequisitionSortField): string | number => {
  const qty = r.approvedQuantity ?? r.quantity;
  if (field === 'code') return r.code;
  if (field === 'item') return r.itemCode ?? '';
  if (field === 'qty') return qty;
  return r.estimatedPrice * qty;
};

/** Unsorted keeps the tab's own order (the LEC check puts urgent and ready first). */
export function sortRequisitions(
  list: readonly RequisitionItem[],
  sort: { field: RequisitionSortField | null; direction: 'asc' | 'desc' },
): RequisitionItem[] {
  const { field, direction } = sort;
  if (!field) return [...list];
  const sign = direction === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    const va = sortValue(a, field);
    const vb = sortValue(b, field);
    return sign * (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb)));
  });
}
