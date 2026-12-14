import type { SortState } from '../components/common/SortHeader';
import type { NexacroItemInfo } from '../data/nexacroItems';
import type { ReplenishmentRule, SubstituteGroup } from '../types/replenishment';

/** One row of the Rules tab: a rule with what is worked out for it. */
export interface RuleRow {
  rule: ReplenishmentRule;
  item: NexacroItemInfo | null;
  group: SubstituteGroup | undefined;
  stock: { available: number; transfer: number };
  threshold: { min: number; target: number; share: number } | null;
  schedule: { nextDueAt: string; daysUntilDue: number } | null;
}

export type RuleSortField = 'code' | 'due' | 'stock' | 'owner';

/** Stock is shown as available / minimum: the lowest cover is the most urgent. */
export function stockCover(r: RuleRow): number | null {
  if (r.rule.minStock === undefined) return null;
  const min = r.threshold?.min ?? r.rule.minStock;
  return min > 0 ? r.stock.available / min : Number.POSITIVE_INFINITY;
}

/** The default order: soonest periodic due first, then code and team. */
const byDefault = (a: RuleRow, b: RuleRow) =>
  (a.schedule?.daysUntilDue ?? Number.MAX_SAFE_INTEGER) - (b.schedule?.daysUntilDue ?? Number.MAX_SAFE_INTEGER) ||
  a.rule.itemCode.localeCompare(b.rule.itemCode) ||
  a.rule.team.localeCompare(b.rule.team);

/**
 * Unsorted (field null) = the default order. Every field sorts ascending first, the most urgent
 * (overdue, lowest cover) at the top; rules without a value go last either way.
 */
export function sortRules(rows: readonly RuleRow[], sort: SortState<RuleSortField>): RuleRow[] {
  const { field, direction } = sort;
  if (!field) return [...rows].sort(byDefault);
  const value = (r: RuleRow): number | string | null => {
    switch (field) {
      case 'code':
        return r.rule.itemCode;
      case 'due':
        return r.schedule?.daysUntilDue ?? null;
      case 'stock':
        return stockCover(r);
      case 'owner':
        return r.rule.ownerName || null;
    }
  };
  const sign = direction === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null || vb === null) return va === vb ? byDefault(a, b) : va === null ? 1 : -1;
    const diff = typeof va === 'string' ? va.localeCompare(vb as string) : va - (vb as number);
    return sign * diff || byDefault(a, b);
  });
}

/** The quick filters over the rules; each counts the rules the other filters leave. */
export type RuleChip = 'ALL' | 'OVERDUE' | 'BELOW_MIN' | 'ACTIVE' | 'PAUSED';
export const RULE_CHIPS: readonly RuleChip[] = ['ALL', 'OVERDUE', 'BELOW_MIN', 'ACTIVE', 'PAUSED'];

/** Overdue and below minimum ask for action, so a paused rule is in neither. */
export function matchesChip(r: RuleRow, chip: RuleChip): boolean {
  switch (chip) {
    case 'ALL':
      return true;
    case 'PAUSED':
      return Boolean(r.rule.paused);
    case 'ACTIVE':
      return !r.rule.paused;
    case 'OVERDUE':
      return !r.rule.paused && r.schedule !== null && r.schedule.daysUntilDue <= 0;
    case 'BELOW_MIN': {
      const cover = stockCover(r);
      return !r.rule.paused && cover !== null && cover < 1;
    }
  }
}
