import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { PersonnelTab } from './PersonnelTab';
import { translator } from '../../../i18n/translate';
import type { PersonnelMember } from '../../../types';

vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ session: null, getToken: () => null, refreshSession: vi.fn() }) }));
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ editPersonnel: false, grantRoles: false }) }));
vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ t: translator('en') }) }));
vi.mock('../../../context/ProcurementContext', () => ({
  useProcurement: () => ({ personnelSource: 'local', personnelError: null, reloadPersonnel: vi.fn(), uploadLocalPersonnel: vi.fn(), teamsList: [] }),
}));
vi.mock('./OrgLinkPanel', () => ({ OrgLinkPanel: () => null }));
vi.mock('./PeopleGrid', () => ({ PeopleGrid: () => null }));
vi.mock('./masterUi', async (orig) => ({
  ...(await orig<typeof import('./masterUi')>()),
  useMasterView: () => ['list', vi.fn()] as const,
}));

const member = (employeeId: string, role: PersonnelMember['role'], processes: string[], process = processes[0] ?? ''): PersonnelMember => ({
  id: employeeId, employeeId, name: `Person ${employeeId}`, role, process, processes, team: 'Team A', isActive: true,
});
const PEOPLE = [member('EMP-S001', 'ENGINEER', ['PE', 'PF'], 'PF'), member('EMP-S002', 'TECHNICIAN', [])];

const renderTab = () =>
  render(
    <PersonnelTab
      personnelList={PEOPLE} filteredPersonnel={PEOPLE} personnelRoleFilter="ALL" setPersonnelRoleFilter={vi.fn()}
      personnelProcessFilter="ALL" setPersonnelProcessFilter={vi.fn()} personnelSearch="" setPersonnelSearch={vi.fn()}
      allProcesses={['PE', 'PF']} onOpenAdd={vi.fn()} onOpenEdit={vi.fn()} onDelete={vi.fn()} onOpenExcelImport={vi.fn()} onExportCsv={vi.fn()}
    />,
  );

describe('PersonnelTab', () => {
  afterEach(cleanup);

  it('filters by every workflow role, Technician included', () => {
    renderTab();
    const options = Array.from((screen.getByLabelText('Workflow role') as HTMLSelectElement).options).map((o) => o.value);
    expect(options).toEqual(['ALL', 'ENGINEER', 'LEC', 'LEADER', 'TECHNICIAN']);
  });

  it("lists a person's processes with the current one, and marks a Technician", () => {
    renderTab();
    const row = screen.getByText('Person EMP-S001').closest('tr')!;
    expect(row.textContent).toContain('PEPF');
    expect(row.textContent).toContain('Now: PF');
    const tech = screen.getByText('Person EMP-S002').closest('tr')!;
    expect(tech.textContent).toContain('TECHNICIAN');
    expect(tech.textContent).not.toContain('ENGINEER');
  });
});
