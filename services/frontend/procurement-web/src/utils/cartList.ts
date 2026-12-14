import type { SortState } from '../components/common/SortHeader';
import type { PurchasePrepItem } from '../types/replenishment';
import type { CheckLevel } from './purchasePrep';

/** Quick filters of the purchase registration list, one per check result. */
export type CartChip = 'ALL' | 'MISSING' | 'WARN' | 'READY';
export const CART_CHIPS: readonly CartChip[] = ['ALL', 'MISSING', 'WARN', 'READY'];

const CHIP_OF: Record<CheckLevel, Exclude<CartChip, 'ALL'>> = { BLOCK: 'MISSING', WARN: 'WARN', OK: 'READY' };

export const matchesCartChip = (level: CheckLevel, chip: CartChip): boolean => chip === 'ALL' || CHIP_OF[level] === chip;

export type CartSortField = 'code' | 'reason';

/**
 * Unsorted keeps the order lines were added in. A line without a demand reason goes last either
 * way: it is the one still to fill in, and the end of the list is where people look for it.
 */
export function sortCart(lines: readonly PurchasePrepItem[], sort: SortState<CartSortField>): PurchasePrepItem[] {
  const { field, direction } = sort;
  if (!field) return [...lines];
  const sign = direction === 'asc' ? 1 : -1;
  const value = (l: PurchasePrepItem) => (field === 'code' ? l.itemCode : l.demandType || null);
  return [...lines].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
    return sign * va.localeCompare(vb);
  });
}
