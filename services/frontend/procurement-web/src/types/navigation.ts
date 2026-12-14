/**
 * Main screens, one job each:
 * qcode-lookup (basic info) -> suggestions (what to buy) -> purchase-prep (register) -> progress (tracking).
 * requisitions is the LEC review queue; EM No master data lives under settings.
 */
export type NavView =
  | 'qcode-lookup'
  | 'suggestions'
  | 'purchase-prep'
  | 'progress'
  | 'requisitions'
  | 'dashboard'
  | 'settings';

export type UserRole = 'ADMIN' | 'REQUESTOR' | 'APPROVER' | 'AUDITOR' | 'VIEWER';

export interface UserProfile {
  employeeId: string; // e.g. EMP-882104
  name: string;       // e.g. David Kim
  role: UserRole;
  team: string;       // e.g. TEAM_2
  teamLabel: string;
  title: string;
}
