import type { NexacroItemInfo } from '../data/nexacroItems';
import type { ProcessType } from '../types/equipment';
import type {
  ReplenishmentRule,
  ReplenishmentSuggestion,
  ReplenishmentTrigger,
  SubstituteGroup,
  SuggestionUrgency,
} from '../types/replenishment';
import { ItemLookup, indexGroups, isPurchaseBlocked, pickPurchaseCode, pooledStock } from './substitutes';
import { isAnyProcess } from './masterData';

const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_REMIND_DAYS = 7;

/** Round a quantity up to the item's minimum order quantity multiple. */
export function roundToMoq(qty: number, moq: number): number {
  const step = moq > 0 ? moq : 1;
  return Math.max(step, Math.ceil(qty / step) * step);
}

/** Next order date and whole days remaining for a periodic rule. */
export function periodicSchedule(
  lastOrderedAt: string,
  intervalDays: number,
  now: Date,
): { nextDueAt: string; daysUntilDue: number } {
  const next = new Date(lastOrderedAt).getTime() + intervalDays * DAY_MS;
  return {
    nextDueAt: new Date(next).toISOString(),
    daysUntilDue: Math.ceil((next - now.getTime()) / DAY_MS),
  };
}

/** Who a purchase is for. Two purchases "match" when code and team agree and, if both name one, the process. */
export interface PurchaseScope {
  itemCode: string;
  team?: string;
  processStep?: ProcessType;
  ruleId?: string;
}

export function sameScope(a: PurchaseScope, b: PurchaseScope): boolean {
  if (a.itemCode !== b.itemCode || (a.team ?? '') !== (b.team ?? '')) return false;
  const anyA = !a.processStep || isAnyProcess(a.processStep);
  const anyB = !b.processStep || isAnyProcess(b.processStep);
  return anyA || anyB || a.processStep === b.processStep;
}

/** Rules are unique per code + team + process (no process = any process). */
export function ruleKey(r: { itemCode: string; team: string; processStep?: string }): string {
  return `${r.itemCode}|${r.team}|${r.processStep ?? '*'}`;
}

export interface SuggestionContext {
  now: Date;
  lookup: ItemLookup;
  groups: readonly SubstituteGroup[];
  /** Every rule; POOLED rules need their siblings on the same code. */
  rules: readonly ReplenishmentRule[];
  /** Lines in the purchase prep cart. */
  prepLines: readonly PurchaseScope[];
  /** Open (not rejected / fulfilled) requisitions. */
  openRequisitions: readonly PurchaseScope[];
  /** Quantity on open requisitions per code, all teams together (stock is shared). */
  openQtyByCode: ReadonlyMap<string, number>;
  /** ISO dates until which a rule's suggestion is hidden, by rule id. */
  snoozedUntil: Readonly<Record<string, string>>;
}

const URGENCY_RANK: Record<SuggestionUrgency, number> = {
  OVERDUE: 0,
  OUT_OF_STOCK: 1,
  BELOW_MIN: 2,
  UPCOMING: 3,
};

/** Minimum-stock threshold and refill target that apply to `rule`, honouring its mode. */
export function minStockThreshold(
  rule: ReplenishmentRule,
  rules: readonly ReplenishmentRule[],
): { min: number; target: number; share: number } | null {
  if (rule.minStock === undefined) return null;
  const own = { min: rule.minStock, target: Math.max(rule.targetStock ?? rule.minStock, rule.minStock), share: 1 };
  if ((rule.minStockMode ?? 'OWN') !== 'POOLED') return own;

  const pooled = rules.filter(
    (r) => r.itemCode === rule.itemCode && !r.paused && r.minStock !== undefined && r.minStockMode === 'POOLED',
  );
  if (!pooled.some((r) => r.id === rule.id)) pooled.push(rule);
  const min = pooled.reduce((s, r) => s + (r.minStock ?? 0), 0);
  const target = pooled.reduce((s, r) => s + Math.max(r.targetStock ?? r.minStock ?? 0, r.minStock ?? 0), 0);
  return { min, target, share: min > 0 ? rule.minStock / min : 1 / pooled.length };
}

/**
 * Evaluate one rule. Returns null when the rule is paused or snoozed, or when
 * no trigger has fired and no periodic order is inside its reminder window.
 */
export function evaluateRule(rule: ReplenishmentRule, ctx: SuggestionContext): ReplenishmentSuggestion | null {
  if (rule.paused) return null;
  const snooze = ctx.snoozedUntil[rule.id];
  if (snooze && new Date(snooze).getTime() > ctx.now.getTime()) return null;

  const item = ctx.lookup(rule.itemCode);
  if (!item) return null;

  const group = indexGroups(ctx.groups).get(rule.itemCode);
  const stock = pooledStock(rule.itemCode, group, ctx.lookup);
  const codes = group ? group.codes : [rule.itemCode];
  const openQty = codes.reduce((sum, c) => sum + (ctx.openQtyByCode.get(c) ?? 0), 0);

  const triggers: ReplenishmentTrigger[] = [];
  let urgency: SuggestionUrgency | null = null;
  let neededQty = rule.orderQty;
  let shortfall: number | undefined;
  let daysUntilDue: number | undefined;
  let nextDueAt: string | undefined;

  const threshold = minStockThreshold(rule, ctx.rules);
  if (threshold) {
    // Stock and open orders are shared by all teams, so one team's order also covers the others.
    const projected = stock.available + openQty;
    if (projected < threshold.min) {
      triggers.push('MIN_STOCK');
      shortfall = Math.ceil((threshold.target - projected) * threshold.share);
      neededQty = rule.minStockMode === 'POOLED' ? shortfall : Math.max(neededQty, shortfall);
      urgency = stock.available <= 0 ? 'OUT_OF_STOCK' : 'BELOW_MIN';
    }
  }

  if (rule.periodic) {
    const schedule = periodicSchedule(rule.periodic.lastOrderedAt, rule.periodic.intervalDays, ctx.now);
    daysUntilDue = schedule.daysUntilDue;
    nextDueAt = schedule.nextDueAt;
    if (daysUntilDue <= 0) {
      triggers.push('PERIODIC');
      urgency = 'OVERDUE';
    } else if (daysUntilDue <= rule.periodic.remindDays) {
      triggers.push('PERIODIC');
      urgency = urgency ?? 'UPCOMING';
    }
  }

  if (urgency === null) return null;

  const purchaseCode = pickPurchaseCode(rule.itemCode, group, ctx.lookup);
  const purchaseItem: NexacroItemInfo = ctx.lookup(purchaseCode) ?? item;
  const suggestedQty = roundToMoq(neededQty, purchaseItem.min_order_qty);
  const scope: PurchaseScope = { itemCode: rule.itemCode, team: rule.team, processStep: rule.processStep };
  const purchaseScope: PurchaseScope = { ...scope, itemCode: purchaseCode };

  return {
    ruleId: rule.id,
    team: rule.team,
    processStep: rule.processStep,
    minStockMode: rule.minStock !== undefined ? rule.minStockMode ?? 'OWN' : undefined,
    otherTeams: [...new Set(ctx.rules.filter((r) => r.itemCode === rule.itemCode && r.team !== rule.team).map((r) => r.team))],
    itemCode: rule.itemCode,
    purchaseCode,
    triggers,
    urgency,
    daysUntilDue,
    nextDueAt,
    availableQty: stock.available,
    openQty,
    shortfall,
    suggestedQty,
    estimatedCost: suggestedQty * purchaseItem.unit_price_sp,
    blocked: isPurchaseBlocked(purchaseItem),
    transferQty: stock.transfer,
    groupId: group?.id,
    inPrepList: ctx.prepLines.some((l) => l.ruleId === rule.id || sameScope(l, scope) || sameScope(l, purchaseScope)),
    hasOpenRequisition: ctx.openRequisitions.some((r) => r.ruleId === rule.id || sameScope(r, scope) || sameScope(r, purchaseScope)),
  };
}

/** Suggestions for all rules, most urgent first, then most overdue, then largest shortfall. */
export function buildSuggestions(rules: readonly ReplenishmentRule[], ctx: SuggestionContext): ReplenishmentSuggestion[] {
  const result: ReplenishmentSuggestion[] = [];
  for (const rule of rules) {
    const s = evaluateRule(rule, ctx);
    if (s) result.push(s);
  }
  return result.sort((a, b) => {
    if (a.urgency !== b.urgency) return URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
    const dueA = a.daysUntilDue ?? Number.POSITIVE_INFINITY;
    const dueB = b.daysUntilDue ?? Number.POSITIVE_INFINITY;
    if (dueA !== dueB) return dueA - dueB;
    return (b.shortfall ?? 0) - (a.shortfall ?? 0);
  });
}

/** Problems with a rule given the other rules: duplicate scope, or a second SHARED minimum on one code. */
export function ruleConflicts(rule: ReplenishmentRule, rules: readonly ReplenishmentRule[]): string[] {
  const others = rules.filter((r) => r.id !== rule.id);
  const problems: string[] = [];
  if (others.some((r) => ruleKey(r) === ruleKey(rule))) {
    problems.push('This team already has a rule for this code and process. Edit that rule instead.');
  }
  if (rule.minStock !== undefined && rule.minStockMode === 'SHARED') {
    const shared = others.find((r) => r.itemCode === rule.itemCode && r.minStock !== undefined && r.minStockMode === 'SHARED');
    if (shared) problems.push(`Team ${shared.team} already owns the shared minimum for ${rule.itemCode}.`);
  }
  return problems;
}

/** Append a team's own name to a shared custom name, separated by " / ", unless it is already there. */
export function mergeCustomName(existing: string | undefined, addition: string): string {
  const add = addition.trim();
  const current = (existing ?? '').trim();
  if (!add) return current;
  if (!current) return add;
  const parts = current.split('/').map((p) => p.trim().toLowerCase());
  return parts.includes(add.toLowerCase()) ? current : `${current} / ${add}`;
}
