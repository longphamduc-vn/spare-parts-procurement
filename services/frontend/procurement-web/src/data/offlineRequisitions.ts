/**
 * Requisitions when procurement-api is not used (signed out: tests, auth disabled).
 *
 * The app keeps its requisitions on procurement-api; it ships no sample requisitions. Tests set
 * theirs here (src/test/setup.ts loads src/test/fixtures/requisitions.json) before rendering.
 */
import type { RequisitionItem } from '../types';
import { isSsoDataMode } from './dataMode';

let offline: RequisitionItem[] = [];

export function setOfflineRequisitions(list: RequisitionItem[]): void {
  offline = list;
}

/** None under SSO. */
export function offlineRequisitions(): RequisitionItem[] {
  return isSsoDataMode() ? [] : offline;
}
