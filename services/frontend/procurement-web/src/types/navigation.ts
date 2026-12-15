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
  /** PO lines loaded from EMS, their status and price (ADMIN, LEC). */
  | 'po-tracking'
  | 'requisitions'
  | 'dashboard'
  | 'settings'
  /** The new Settings, section by section, while the old one stays (settings-redesign-plan). */
  | 'setup'
  /** Operations: ops-workflow's runs and workflows, super admins only. */
  | 'ops';

export type UserRole = 'ADMIN' | 'REQUESTOR' | 'APPROVER' | 'AUDITOR' | 'VIEWER';

export interface UserProfile {
  employeeId: string; // e.g. EMP-882104
  name: string;       // e.g. David Kim
  role: UserRole;
  team: string;       // e.g. TEAM_2
  teamLabel: string;
  title: string;
}
