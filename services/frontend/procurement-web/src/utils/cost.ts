import { hasPrice } from './qcodeVerdict';
import { isPurchase } from './requisitionPurpose';
import type { NexacroItemInfo } from '../data/nexacroItems';
import type { LecReviewerConfig } from '../types/personnel';
import type { RequisitionItem, RequisitionStatus } from '../types/requisition';

/** Requisitions that still count as money to be spent (not closed, not received); purchases only. */
const OPEN_SPEND: readonly RequisitionStatus[] = ['SUBMITTED', 'PENDING', 'UNDER_REVIEW', 'FEEDBACK_PENDING', 'APPROVED', 'ORDERED'];

export interface CostStep {
  label: string;
  quantity: number;
  amount: number;
}

/** Everything about the money of one requisition, for the review panel. */
export interface CostOverview {
  currency: string;
  unit: string;
  unitPrice: number;
  /** Where the unit price comes from. */
  priceSource: 'COST_TEAM' | 'REGISTERED';
  priceBy?: string;
  /** Price at registration, when it was replaced since. */
  registeredUnitPrice?: number;
  /** Current EMS catalog price (SP), when it differs from the unit price used. */
  catalogPrice?: number;
  /** No usable price: EMS price status other than UP001, or a zero price. An RFQ is needed. */
  noPrice: boolean;
  requested: CostStep;
  /** Quantity steps after the request (LEC, leader, final), only those that happened. */
  steps: CostStep[];
  current: CostStep;
  /** Amount removed by the review (requested − current, at the current price). */
  reduction: number;
  moq: number;
  /** Current quantity rounded up to MOQ, when it is not a multiple. */
  moqRounded?: CostStep;
  strategy?: RequisitionItem['procurementStrategy'];
  /** Saving of the chosen fulfilment option (WH2, repair, substitute). */
  savings: number;
  /** What is left to buy: current amount − savings. */
  netPurchase: number;
  /** Approval limit of the reviewer who confirms; undefined when none is set. */
  limit?: { reviewer: string; amount: number; exceeded: boolean };
  /** Other open requisitions for the same code. */
  sameCode: { count: number; quantity: number; amount: number };
  /** Other open requisitions of the same team. */
  team: { count: number; amount: number };
}

const amountOf = (r: RequisitionItem) => (r.approvedQuantity ?? r.quantity) * (r.estimatedPrice || 0);

export function costOverview(
  req: RequisitionItem,
  ctx: { item?: NexacroItemInfo | null; reviewers?: readonly LecReviewerConfig[]; requisitions?: readonly RequisitionItem[] } = {},
): CostOverview {
  const price = req.estimatedPrice || 0;
  const step = (label: string, quantity: number): CostStep => ({ label, quantity, amount: quantity * price });
  const requested = step('Requested', req.quantity);

  const steps: CostStep[] = [];
  const leaderQty = req.leaderDecision?.outcome === 'APPROVE' ? req.leaderDecision.quantity : undefined;
  if (leaderQty !== undefined) steps.push(step('Leader approved', leaderQty));
  if (req.status === 'APPROVED' || req.status === 'ORDERED' || req.status === 'FULFILLED') steps.push(step('Final approved', req.approvedQuantity ?? req.quantity));
  const currentQty = req.approvedQuantity ?? req.quantity;
  const current = step('Current', currentQty);

  const moq = ctx.item?.min_order_qty || req.moq || 1;
  const moqRounded = moq > 1 && currentQty % moq !== 0 ? step('Rounded to MOQ', Math.ceil(currentQty / moq) * moq) : undefined;

  const savings = req.costSavingUSD ?? 0;
  const catalog = ctx.item?.unit_price_sp;

  const assigned = ctx.reviewers?.find((r) => r.employeeId === req.assignedReviewerEmployeeId);
  const limit =
    assigned && assigned.approvalLimitUSD !== undefined
      ? { reviewer: assigned.name, amount: assigned.approvalLimitUSD, exceeded: current.amount > assigned.approvalLimitUSD }
      : undefined;

  const others = (ctx.requisitions ?? []).filter((r) => r.id !== req.id && isPurchase(r) && OPEN_SPEND.includes(r.status));
  const same = others.filter((r) => r.itemCode && req.itemCode && r.itemCode.toUpperCase() === req.itemCode.toUpperCase());
  const team = others.filter((r) => (req.team ? r.team === req.team : r.department === req.department));

  return {
    currency: req.currency || 'USD',
    unit: req.unit,
    unitPrice: price,
    priceSource: req.costDecision?.unitPrice !== undefined ? 'COST_TEAM' : 'REGISTERED',
    priceBy: req.costDecision?.unitPrice !== undefined ? req.costDecision.by : undefined,
    registeredUnitPrice: req.registeredUnitPrice !== undefined && req.registeredUnitPrice !== price ? req.registeredUnitPrice : undefined,
    catalogPrice: catalog !== undefined && catalog !== price ? catalog : undefined,
    noPrice: !(price > 0) || (ctx.item != null && !hasPrice(ctx.item.unit_price_status_code)),
    requested,
    steps,
    current,
    reduction: requested.amount - current.amount,
    moq,
    moqRounded,
    strategy: req.procurementStrategy,
    savings,
    netPurchase: Math.max(0, current.amount - savings),
    limit,
    sameCode: { count: same.length, quantity: same.reduce((n, r) => n + (r.approvedQuantity ?? r.quantity), 0), amount: same.reduce((n, r) => n + amountOf(r), 0) },
    team: { count: team.length, amount: team.reduce((n, r) => n + amountOf(r), 0) },
  };
}
