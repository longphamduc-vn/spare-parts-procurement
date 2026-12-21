/**
 * Main screens, one job each:
 * qcode-lookup (basic info) -> suggestions (what to buy) -> purchase-prep (register) -> progress (tracking).
 * requisitions is the LEC review queue; master data and policy live under setup (Settings).
 */
export type NavView =
  | 'qcode-lookup'
  | 'suggestions'
  | 'purchase-prep'
  | 'progress'
  | 'requisitions'
  | 'dashboard'
  /** Settings: master data, purchasing and system sections (/setup). */
  | 'setup'
  /** Operations: ops-workflow's runs and workflows, super admins only. */
  | 'ops'
  /** EBOM: the codes each machine, unit and assembly of a process uses (/ebom). */
  | 'ebom';

export type UserRole = 'ADMIN' | 'REQUESTOR' | 'LEC' | 'VIEWER';

export interface UserProfile {
  employeeId: string; // e.g. EMP-882104
  name: string;       // e.g. David Kim
  role: UserRole;
  team: string;       // team id from Settings
  teamLabel: string;
  title: string;
}
