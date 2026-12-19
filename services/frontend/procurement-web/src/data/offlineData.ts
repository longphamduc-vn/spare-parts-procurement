/**
 * Master data, people, teams, LEC reviewers, EM Nos, SG targets, stock issues and a purchase-prep
 * cart when procurement-api is not used (signed out: tests, auth disabled).
 *
 * The app ships no sample data: signed in, all of it comes from procurement-api; signed out it is
 * empty unless a test sets it (src/test/setup.ts, from src/test/sample). Under SSO it is always
 * empty.
 */
import type { EmNoRecord, LecReviewerConfig, PersonnelMember, PurchasePrepItem, RequisitionItem, TeamConfig, UserProfile, UserRole } from '../types';
import type { LineConfig, PartConfig, ProcessConfig, UnitConfig } from '../types/masterData';
import type { SgStore } from '../utils/sgTarget';
import type { StockIssue } from '../utils/dashboard';
import { isSsoDataMode } from './dataMode';

export interface OfflineData {
  processes: ProcessConfig[];
  lines: LineConfig[];
  parts: PartConfig[];
  units: UnitConfig[];
  teams: TeamConfig[];
  personnel: PersonnelMember[];
  lecReviewers: LecReviewerConfig[];
  emNos: EmNoRecord[];
  /** SG targets for months and teams the stored ones lack. */
  sg: () => SgStore;
  /** Stock issues (xuất kho) of the dashboard. */
  stockIssues: (requisitions: RequisitionItem[]) => StockIssue[];
  purchasePrep: PurchasePrepItem[];
  /** Who the app acts as for each role while signed out (LEC: the LEC reviewers instead). */
  personas: Partial<Record<UserRole, Pick<UserProfile, 'employeeId' | 'name' | 'title'>>>;
}

const EMPTY: OfflineData = {
  processes: [], lines: [], parts: [], units: [], teams: [], personnel: [], lecReviewers: [], emNos: [],
  sg: () => ({}), stockIssues: () => [], purchasePrep: [], personas: {},
};
let offline: OfflineData = EMPTY;

export function setOfflineData(data: Partial<OfflineData> | null): void {
  offline = { ...EMPTY, ...data };
}

export function offlineData(): OfflineData {
  return isSsoDataMode() ? EMPTY : offline;
}
