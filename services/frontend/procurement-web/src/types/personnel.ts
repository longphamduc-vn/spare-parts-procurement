import { ProcessType, FactoryLineType } from './equipment';
import type { BudgetTeam } from './masterData';

/** The app role stored on the person (design v7); a lead is the flag `isLead`, not a role. */
export type PersonnelRole = 'REQUESTOR' | 'LEC' | 'VIEWER' | 'ADMIN';

export interface PersonnelMember {
  id: string;
  employeeId: string; // employees_id e.g. VH900001
  name: string;
  role: PersonnelRole;
  /** A lead of their team or part: reads the whole part where the role gives nothing. */
  isLead?: boolean;
  /** The process worked on now: "" or one of `processes`. */
  process: ProcessType; // PA, PB, PC, PD, PE, PF
  /** Processes of the person (an Engineer's: within their part's); empty: none. Left out on a write: kept. */
  processes?: ProcessType[];
  /** TEAM node code of the organisation; "" = not placed yet. */
  team: string;
  /** PART node code within the team; "" = the whole team. */
  part?: string;
  /** Purchase-side task codes (utils/duties.ts); empty: none. */
  duties?: string[];
  /** Extra mail recipients, ";"-separated. */
  cc?: string;
  email?: string;
  phone?: string;
  title?: string;
  isActive: boolean;
  notes?: string;
  /** Login name (EMS ssoId): links the person to their sign-in and app role. */
  ssoId?: string | null;
  /** Saved in procurement-api: where the person came from (LOGIN: added when they signed in). */
  source?: 'MANUAL' | 'EMS' | 'IMPORT' | 'LOGIN';
  emsSyncedAt?: string | null;
  /** The role that applies (the default role when none was granted), null without a login name. */
  appRole?: 'ADMIN' | 'REQUESTOR' | 'LEC' | 'VIEWER' | null;
  isSuperAdmin?: boolean;
  /** false: the default role (nobody granted one). */
  appRoleGranted?: boolean;
  lastLoginAt?: string | null;
  /** As read from the server: sent back with a batch so a change made since is refused. */
  updatedAt?: string;
  /** EMS department code of the person. */
  departmentCode?: string;
}

export interface TeamConfig extends BudgetTeam {
  id: string;
  name: string;
  code: string;
  leadName: string;
  leadEmployeeId: string;
  /** Derived on the server from the processes of its units: read only. */
  assignedProcesses: ProcessType[];
  assignedLines: FactoryLineType[];
  location: string;
  active: boolean;
  /** Full EMS department name and code of the team (Team > Part > Unit). */
  department?: string;
  departmentCode?: string;
  /** Department of the company the team belongs to (DepartmentConfig.code); empty: not set. */
  deptCode?: string;
}

export interface LecReviewerConfig {
  id: string;
  employeeId: string;
  name: string;
  title: string;
  team: string;
  assignedProcesses: ProcessType[];
  approvalLimitUSD: number;
  email: string;
  isActive: boolean;
}

export interface PolicySettings {
  agingThresholdDays: number;
  autoApproveLimitUSD: number;
  autoBlockDisuse: boolean;
  enforceCiCheck: boolean;
  enforceEbomEmLength: boolean;
  engineApiUrl: string;
  emsSimulationUrl: string;
}
