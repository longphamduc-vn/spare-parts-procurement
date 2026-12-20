import type { UserRole } from '../types/navigation';
import type { PersonnelRole } from '../types/personnel';

/** Shown names of the roles (docs/plans/permissions-plan.md); the codes stay as stored. */
export const ROLE_LABELS: Readonly<Record<UserRole, string>> = {
  ADMIN: 'Admin',
  LEC: 'LEC',
  REQUESTOR: 'Engineer',
  VIEWER: 'Viewer',
};

/** Roles in the order they are offered. */
export const ROLE_ORDER: readonly UserRole[] = ['REQUESTOR', 'LEC', 'VIEWER', 'ADMIN'];

export const roleLabel = (role: string): string => ROLE_LABELS[role as UserRole] ?? role;

/**
 * Shown names of the roles People sets (design v7: the app role is kept on the person). A lead is
 * the flag `isLead`; purchase-side people are Viewers with tasks.
 */
export const PERSONNEL_ROLE_LABELS: Readonly<Record<PersonnelRole, string>> = {
  REQUESTOR: 'Requestor',
  LEC: 'LEC',
  VIEWER: 'Viewer',
  ADMIN: 'Admin',
};

/** People roles in the order they are offered. */
export const PERSONNEL_ROLE_ORDER: readonly PersonnelRole[] = ['REQUESTOR', 'LEC', 'VIEWER', 'ADMIN'];

export const personnelRoleLabel = (role: string): string => PERSONNEL_ROLE_LABELS[role as PersonnelRole] ?? role;

/** Scope of a permission: which rows it covers (procurement-api auth/permissions.py). */
export type Scope = 'ALL' | 'DEPT' | 'TEAM' | 'PART' | 'PROCESS' | 'OWN';

/** Not a role: the row of a person flagged ``is_lead``, used where their role gives nothing. */
export const LEAD = 'LEAD';
type TableRow = UserRole | typeof LEAD;

const A = 'ADMIN', L = 'LEC', E = 'REQUESTOR', D = LEAD;
/**
 * The permission table of procurement-api (auth/permissions.py): permission -> role -> scope.
 * Signed in, the session's own list wins; this copy serves offline use and "view as".
 */
export const PERMISSION_TABLE: Readonly<Record<string, Partial<Record<TableRow, Scope>>>> = {
  'requisition.read': { [A]: 'ALL', [L]: 'DEPT', [E]: 'TEAM', [D]: 'PART' },
  'requisition.create': { [E]: 'PROCESS' },
  'requisition.edit': { [E]: 'OWN' },
  'requisition.review': { [L]: 'DEPT' },
  'requisition.leader_step': { [L]: 'DEPT' },
  'requisition.delivery': { [L]: 'DEPT' },
  'requisition.price_steps': { [L]: 'DEPT' },
  'replenishment.read': { [A]: 'ALL', [L]: 'DEPT', [E]: 'TEAM', [D]: 'PART' },
  'replenishment.rule.edit': { [E]: 'PROCESS' },
  'replenishment.substitute.edit': { [L]: 'DEPT', [E]: 'PROCESS' },
  'replenishment.item_note.edit': { [L]: 'DEPT', [E]: 'PROCESS' },
  'replenishment.cart': { [E]: 'OWN' },
  'item.common.mark': { [L]: 'DEPT' },
  'ebom.edit': { [A]: 'ALL', [E]: 'PROCESS' },
  'parts.edit': { [A]: 'ALL', [E]: 'ALL' },
  'config.reasons.edit': { [A]: 'ALL', [L]: 'DEPT' },
  'config.alerts.edit': { [A]: 'ALL' },
  'config.sg.edit': { [A]: 'ALL', [L]: 'DEPT' },
  'config.sourcing.edit': { [A]: 'ALL', [L]: 'DEPT' },
  'config.lec.assign': { [A]: 'ALL' },
  'master.process_line.edit': { [A]: 'ALL' },
  'master.department.edit': { [A]: 'ALL' },
  'master.org.edit': { [L]: 'DEPT' },
  'master.budget.edit': { [A]: 'ALL' },
  'master.emno.edit': { [L]: 'DEPT', [E]: 'TEAM' },
  'personnel.edit': { [A]: 'ALL', [L]: 'DEPT' },
  'users.role.grant': { [A]: 'ALL' },
  'users.position.edit': { [A]: 'ALL', [L]: 'DEPT', [E]: 'OWN' },
  'items.load': { [A]: 'ALL' },
  'drawings.upload': { [A]: 'ALL', [L]: 'ALL', [E]: 'ALL', [D]: 'ALL' },
  'drawings.manage': { [A]: 'ALL', [L]: 'ALL' },
  'audit.read': { [A]: 'ALL' },
  'ems_po.read': { [A]: 'ALL', [L]: 'ALL' },
  'ems_po.sync': { [A]: 'ALL' },
  'ems_po.correct': { [A]: 'ALL' },
  'ems_po.ignore': { [A]: 'ALL', [L]: 'ALL' },
  // Operations (ops-workflow console): no role, so only super admins (their session lists them).
  'ops.read': {},
  'ops.run': {},
  'ops.database': {},
};

/** Every permission of ``role`` with its scope, from the table above; a lead's where the role gives none. */
export function grantedTo(role: UserRole, isLead = false): Record<string, Scope> {
  const out: Record<string, Scope> = {};
  for (const [perm, roles] of Object.entries(PERMISSION_TABLE)) {
    const scope = roles[role] ?? (isLead ? roles[LEAD] : undefined);
    if (scope) out[perm] = scope;
  }
  return out;
}

/**
 * What the screens offer. REQUESTOR is the line engineer, LEC the reviewer; a lead (``is_lead``) reads their part.
 * ADMIN sets up (master data, roles, settings) and reads; it does not work requisitions.
 */
export interface Permissions {
  /** Replenishment rules (periodic / minimum stock): engineers. */
  editRules: boolean;
  /** Substitute groups: engineers and LEC. */
  editSubstituteGroups: boolean;
  /** Purchase prep cart and submitting requisitions: engineers. */
  registerPurchases: boolean;
  /** Engineer's usage plan (start / end) on a requisition. */
  editUsagePlan: boolean;
  /** LEC re-schedule of the usage plan, ETD and ETA. */
  editDelivery: boolean;
  /** LEC review of requisitions. */
  reviewRequisitions: boolean;
  /** Requisitions are shown at all (not to Viewer). */
  readRequisitions: boolean;
  /** Rules and suggestions are shown (not to Viewer). */
  readReplenishment: boolean;
  /** LEC records the leader's step for them. */
  recordLeaderStep: boolean;
  /** EM No master data in Settings: LEC and engineers. */
  editEmNo: boolean;
  /** Teams, parts and units in Settings: LEC. */
  editMasterData: boolean;
  /** Processes and lines in Settings: ADMIN. */
  editLines: boolean;
  /** Departments of the company (Tech Team 1, Purchase Team, ...): ADMIN. */
  editDepartments: boolean;
  /** Budget Team of teams, parts and units: ADMIN. */
  editBudget: boolean;
  /** Items common to every process of the department: LEC. */
  markCommon: boolean;
  /** EBOM of a process (its codes, rows and required types): its engineers, and ADMIN for every process. */
  editEbom: boolean;
  /** Part groups and item models, shared by every process: engineers and ADMIN. */
  editParts: boolean;
  /** Demand reasons: ADMIN and LEC. */
  editReasons: boolean;
  /** Overdue alert thresholds: ADMIN. */
  editAlerts: boolean;
  /** SG targets: ADMIN and LEC. */
  editSg: boolean;
  /** Sourcing contacts and mail templates: ADMIN and LEC. */
  editSourcing: boolean;
  /** Who reviews as LEC: ADMIN. */
  assignLec: boolean;
  /** People of Settings: ADMIN and LEC. */
  editPersonnel: boolean;
  /** Roles of the users: ADMIN. */
  grantRoles: boolean;
  /** Load / sync the item catalogue: ADMIN. */
  loadItems: boolean;
  /** Add pictures to a Q-code's drawings (and remove one's own): every role but Viewer (it only reads). */
  uploadDrawings: boolean;
  /** Hide FDM drawings and remove anyone's pictures: ADMIN and LEC. */
  manageDrawings: boolean;
  /** EMS PO tracking: read the lines (ADMIN, LEC). */
  readEmsPo: boolean;
  /** Run and schedule the EMS PO sync: ADMIN. */
  syncEmsPo: boolean;
  /** Correct EMS PO data (budget team, EM No, requestor, department): ADMIN. */
  correctEmsPo: boolean;
  /** Set aside a rejected PRV created by mistake: ADMIN and LEC. */
  ignoreEmsPo: boolean;
  /** Operations area (runs, workflows, connectors): super admins. */
  readOps: boolean;
  /** Start, replay, cancel and delete runs, decide approvals, reload workflows: super admins. */
  runOps: boolean;
  /** ops-workflow's database view: super admins. */
  readOpsDatabase: boolean;
}

/** Flags for ``role`` (and a lead's rows); ``granted`` (the session's permissions) wins when given. */
export function permissionsFor(role: UserRole, granted?: Record<string, string>, isLead = false): Permissions {
  const has = (perm: string) => !!(granted ?? grantedTo(role, isLead))[perm];
  return {
    editRules: has('replenishment.rule.edit'),
    editSubstituteGroups: has('replenishment.substitute.edit'),
    registerPurchases: has('requisition.create'),
    editUsagePlan: has('requisition.edit'),
    editDelivery: has('requisition.delivery'),
    reviewRequisitions: has('requisition.review'),
    readRequisitions: has('requisition.read'),
    readReplenishment: has('replenishment.read'),
    recordLeaderStep: has('requisition.leader_step'),
    editEmNo: has('master.emno.edit'),
    editMasterData: has('master.org.edit'),
    editLines: has('master.process_line.edit'),
    editDepartments: has('master.department.edit'),
    editBudget: has('master.budget.edit'),
    markCommon: has('item.common.mark'),
    editEbom: has('ebom.edit'),
    editParts: has('parts.edit'),
    editReasons: has('config.reasons.edit'),
    editAlerts: has('config.alerts.edit'),
    editSg: has('config.sg.edit'),
    editSourcing: has('config.sourcing.edit'),
    assignLec: has('config.lec.assign'),
    editPersonnel: has('personnel.edit'),
    grantRoles: has('users.role.grant'),
    loadItems: has('items.load'),
    uploadDrawings: has('drawings.upload'),
    manageDrawings: has('drawings.manage'),
    readEmsPo: has('ems_po.read'),
    syncEmsPo: has('ems_po.sync'),
    correctEmsPo: has('ems_po.correct'),
    ignoreEmsPo: has('ems_po.ignore'),
    readOps: has('ops.read'),
    runOps: has('ops.run'),
    readOpsDatabase: has('ops.database'),
  };
}

/** The same screens without any change: for an ADMIN viewing the app as another role. */
export function readOnly(p: Permissions): Permissions {
  const out = { ...p };
  for (const key of Object.keys(out) as (keyof Permissions)[]) {
    if (!key.startsWith('read')) out[key] = false;
  }
  return out;
}
