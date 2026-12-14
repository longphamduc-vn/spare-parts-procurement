/**
 * Replenishment data when procurement-api is not used (signed out: tests, auth disabled).
 *
 * The app keeps rules, substitute groups, custom names and lead times on procurement-api; it
 * ships no samples. Tests set theirs here (src/test/setup.ts loads
 * src/test/fixtures/replenishment.json) before rendering.
 */
import type { ReplenishmentRule, SubstituteGroup } from '../types';
import { isSsoDataMode } from './dataMode';

export interface OfflineReplenishment {
  rules: ReplenishmentRule[];
  groups: SubstituteGroup[];
  customNames: Record<string, string>;
  leadTimes: Record<string, number>;
}

const EMPTY: OfflineReplenishment = { rules: [], groups: [], customNames: {}, leadTimes: {} };
let offline: OfflineReplenishment = EMPTY;

export function setOfflineReplenishment(data: OfflineReplenishment | null): void {
  offline = data ?? EMPTY;
}

/** Empty under SSO. */
export function offlineReplenishment(): OfflineReplenishment {
  return isSsoDataMode() ? EMPTY : offline;
}
