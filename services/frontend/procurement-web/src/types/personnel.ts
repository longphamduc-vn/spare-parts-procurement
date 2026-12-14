import { ProcessType, FactoryLineType } from './equipment';

export type PersonnelRole = 'ENGINEER' | 'LEC' | 'LEADER';

export interface PersonnelMember {
  id: string;
  employeeId: string; // employees_id e.g. VH900001
  name: string;
  role: PersonnelRole; // ENGINEER, LEC, LEADER
  process: ProcessType; // PA, PB, PC, PD, PE, PF
  team: string; // e.g. Assembly Technology Team 2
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
}

export interface TeamConfig {
  id: string;
  name: string;
  code: string;
  leadName: string;
  leadEmployeeId: string;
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
