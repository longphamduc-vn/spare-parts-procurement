import { useOptionalReplenishment } from '../context/ReplenishmentContext';
import { useLoad } from './useLoad';

export interface ItemCheckState {
  /** Codes still being read. */
  checking: boolean;
  error: string | null;
}

/**
 * Reads the items of codes the app does not know yet from procurement-api (catalogue, else EMS),
 * so a code typed or imported is judged on the real catalogue, not only on the codes in use.
 * Signed out, or outside ReplenishmentProvider, nothing is read.
 */
export function useItemCheck(unknownCodes: readonly string[]): ItemCheckState {
  const ctx = useOptionalReplenishment();
  const loadItems = ctx?.loadItems;
  const key = [...new Set(unknownCodes)].sort().join(',');
  const { loading, error } = useLoad(key && loadItems ? () => loadItems(key.split(',')) : null, [key, loadItems]);
  return { checking: loading, error: error || null };
}
