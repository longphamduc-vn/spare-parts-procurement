import { describe, expect, it } from 'vitest';
import { grantedTo, permissionsFor, personnelRoleLabel, PERSONNEL_ROLE_ORDER, readOnly } from './permissions';

describe('permissions', () => {
  it('follows the permission table of procurement-api', () => {
    const engineer = permissionsFor('REQUESTOR');
    expect(engineer.registerPurchases && engineer.editRules && engineer.editEmNo).toBe(true);
    expect(engineer.reviewRequisitions || engineer.markCommon).toBe(false);
    const lec = permissionsFor('APPROVER');
    expect(lec.reviewRequisitions && lec.markCommon && lec.editMasterData && lec.editPersonnel).toBe(true);
    expect(lec.registerPurchases || lec.grantRoles).toBe(false);
    // ADMIN sets up and reads: no requisition work.
    const admin = permissionsFor('ADMIN');
    expect(admin.grantRoles && admin.editLines && admin.loadItems && admin.readRequisitions).toBe(true);
    expect(admin.registerPurchases || admin.reviewRequisitions || admin.editRules).toBe(false);
    // Lead reads; Viewer sees no requisitions.
    expect(grantedTo('AUDITOR')).toEqual({ 'requisition.read': 'PART', 'replenishment.read': 'PART', 'drawings.upload': 'ALL' });
    expect(permissionsFor('VIEWER').readRequisitions).toBe(false);
  });

  it('prefers the permissions listed by the session', () => {
    const superAdmin = permissionsFor('ADMIN', { 'requisition.create': 'ALL', 'requisition.review': 'ALL' });
    expect(superAdmin.registerPurchases && superAdmin.reviewRequisitions).toBe(true);
    expect(superAdmin.grantRoles).toBe(false);
  });

  it('opens Operations to super admins only', () => {
    for (const role of ['ADMIN', 'APPROVER', 'REQUESTOR', 'AUDITOR', 'VIEWER'] as const) {
      const p = permissionsFor(role);
      expect(p.readOps || p.runOps || p.readOpsDatabase).toBe(false);
    }
    const superAdmin = permissionsFor('ADMIN', { 'ops.read': 'ALL', 'ops.run': 'ALL', 'ops.database': 'ALL' });
    expect(superAdmin.readOps && superAdmin.runOps && superAdmin.readOpsDatabase).toBe(true);
    expect(readOnly(superAdmin).runOps).toBe(false);
  });

  it('lets only ADMIN change the Budget Team', () => {
    expect(permissionsFor('ADMIN').editBudget).toBe(true);
    for (const role of ['APPROVER', 'REQUESTOR', 'AUDITOR', 'VIEWER'] as const) expect(permissionsFor(role).editBudget).toBe(false);
    expect(readOnly(permissionsFor('ADMIN')).editBudget).toBe(false);
  });

  it('gives the EMS PO sync and corrections to ADMIN, the reading and ignoring to LEC too', () => {
    const admin = permissionsFor('ADMIN');
    expect(admin.syncEmsPo && admin.correctEmsPo && admin.readEmsPo && admin.ignoreEmsPo).toBe(true);
    const lec = permissionsFor('APPROVER');
    expect(lec.readEmsPo && lec.ignoreEmsPo).toBe(true);
    expect(lec.syncEmsPo || lec.correctEmsPo).toBe(false);
    for (const role of ['REQUESTOR', 'AUDITOR', 'VIEWER'] as const) expect(permissionsFor(role).readEmsPo).toBe(false);
    expect(readOnly(admin).syncEmsPo).toBe(false);
  });

  it('lets only LEC (and super admins) import the organisation', () => {
    expect(permissionsFor('APPROVER').importOrg).toBe(true);
    for (const role of ['ADMIN', 'REQUESTOR', 'AUDITOR', 'VIEWER'] as const) expect(permissionsFor(role).importOrg).toBe(false);
    // Neither org nor department edit is enough; a super admin's session lists master.org.import.
    expect(permissionsFor('ADMIN', { 'master.org.edit': 'ALL', 'master.department.edit': 'ALL' }).importOrg).toBe(false);
    expect(permissionsFor('VIEWER', { 'master.org.import': 'ALL' }).importOrg).toBe(true);
    expect(readOnly(permissionsFor('APPROVER')).importOrg).toBe(false);
  });
});

describe('personnelRoleLabel', () => {
  it('names every workflow role, Technician included', () => {
    expect(PERSONNEL_ROLE_ORDER).toEqual(['ENGINEER', 'LEC', 'LEADER', 'TECHNICIAN']);
    expect(PERSONNEL_ROLE_ORDER.map(personnelRoleLabel)).toEqual(['Requestor', 'LEC', 'Leader', 'Technician']);
    expect(personnelRoleLabel('OTHER')).toBe('OTHER');
  });
});

describe('readOnly', () => {
  it('keeps what may be read, nothing that changes', () => {
    const p = readOnly(permissionsFor('APPROVER'));
    expect(p.readRequisitions && p.readReplenishment).toBe(true);
    expect(p.reviewRequisitions || p.markCommon || p.editMasterData).toBe(false);
  });
});
