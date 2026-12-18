import { ProcessType, FactoryLineType } from './equipment';
import type { BudgetTeam } from './masterData';

/** Workflow role. TECHNICIAN sees the whole part and only reads (app role VIEWER). */
export type PersonnelRole = 'ENGINEER' | 'LEC' | 'LEADER' | 'TECHNICIAN' | 'NONE';

export interface PersonnelMember {
  id: string;
  employeeId: string; // employees_id e.g. VH900001
  name: string;
  role: PersonnelRole;
  /** The process worked on now: "" or one of `processes`. */
  process: ProcessType; // PA, PB, PC, PD, PE, PF
  /** Processes of the person (an Engineer's: within their part's); empty: none. Left out on a write: kept. */
  processes?: ProcessType[];
  /** TEAM node code of the organisation; "" = not placed yet. */
  team: string;
  /** PART node code within the team; "" = the whole team. */
  part?: string;
  /** Purchase-side tasks, "FUNCTION.TASK" (utils/duties.ts); empty: none. */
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
  department?: string;
  /** Saved in procurement-api: where the person came from. */
  source?: 'MANUAL' | 'EMS' | 'IMPORT';
  emsSyncedAt?: string | null;
  /** App role of the login (procurement-api), null without a login name. */
  appRole?: 'ADMIN' | 'REQUESTOR' | 'APPROVER' | 'AUDITOR' | 'VIEWER' | null;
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
