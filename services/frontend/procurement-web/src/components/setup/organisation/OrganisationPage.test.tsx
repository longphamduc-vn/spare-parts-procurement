import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { permissionsFor, type Permissions } from '../../../utils/permissions';
import { masterApi } from '../../../services/masterApi';
import type { PartConfig, UnitConfig } from '../../../types/masterData';
import type { TeamConfig } from '../../../types/personnel';
import { OrganisationPage } from './OrganisationPage';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
vi.mock('../../../hooks/useViewState', async () => {
  const { useState } = await import('react');
  return { useViewState: <T,>(_key: string, initial: T) => useState<T>(initial) };
});
const getToken = () => 'token';
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
let perms: Permissions;
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => perms }));
const notify = vi.fn();
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));
vi.mock('../../views/settings/DepartmentImportModal', () => ({ DepartmentImportModal: () => <div>EMS departments modal</div> }));
vi.mock('./OrgImportModal', () => ({ OrgImportModal: () => <div>Org import modal</div> }));
vi.mock('../../../services/masterApi', async (orig) => {
  const real = await orig<typeof import('../../../services/masterApi')>();
  return { ...real, masterApi: { ...real.masterApi, setBudget: vi.fn(async () => ({})) } };
});

const team: TeamConfig = {
  id: 'T1', name: 'Assembly Team 1', code: '70001', leadName: '', leadEmployeeId: '', assignedProcesses: ['BD'], assignedLines: [],
  location: '', active: true, department: 'Assembly Technology Team 1',
};
const part: PartConfig = { code: 'P1', name: 'Bonding', team: 'T1', processes: ['BD'], active: true, department: 'Bonding Part', budgetCode: '70001', emsBudgetCode: '70001', budgetName: 'Assembly Team 1' };
const units: UnitConfig[] = [
  { code: 'U1', name: 'Bonding A', part: 'P1', processes: ['BD'], active: true, department: 'Bonding Unit A' },
  { code: 'U2', name: 'Typed Unit', part: 'P1', processes: [], active: true },
];
const reload = vi.fn(async () => undefined);
const saveBatch = vi.fn(async () => []);
let departments: { code: string; name: string }[] = [];
let parts: PartConfig[] = [part];
let sync = { mode: 'server', error: null as string | null, problems: [], saving: false };
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({
    departments, master: { teams: [team] }, parts, units,
    processes: [{ code: 'BD', name: 'Bond', sortOrder: 1, active: true }, { code: 'DB', name: 'Die bond', sortOrder: 2, active: true }],
    sync, reload, saveBatch,
  }),
}));

const rowOf = (name: string) => screen.getAllByText(name)[0].closest('tr')!;

describe('OrganisationPage', () => {
  beforeEach(() => {
    perms = permissionsFor('ADMIN', { 'master.org.edit': 'ALL', 'master.org.import': 'ALL', 'master.budget.edit': 'ALL' });
    sync = { mode: 'server', error: null, problems: [], saving: false };
    departments = [];
    parts = [part];
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('lists teams, parts and units, filters by chip and by find', () => {
    render(<OrganisationPage />);
    expect(screen.getByText('4 of 4 entries')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Units/ }));
    expect(screen.getByText('2 of 4 entries')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Not in EMS/ }));
    expect(screen.getByText('1 of 4 entries')).toBeTruthy();
    expect(screen.getByText('Typed Unit')).toBeTruthy();
    fireEvent.click(screen.getByText('Reset'));
    fireEvent.change(screen.getByLabelText('Find in results'), { target: { value: 'bonding a' } });
    expect(screen.getByText('1 of 4 entries')).toBeTruthy();
  });

  it('offers the import, EMS load, export and checkboxes to an editor', () => {
    render(<OrganisationPage />);
    const names = screen.getAllByRole('button').map((b) => b.textContent?.trim());
    const actions = ['Export', 'Template', 'Import', 'Add from EMS'];
    expect(names.filter((n) => actions.includes(n ?? ''))).toEqual(actions);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(screen.getByText('Org import modal')).toBeTruthy();
    expect(screen.getByText('Add from EMS')).toBeTruthy();
    fireEvent.click(within(rowOf('Bonding')).getByRole('checkbox'));
    expect(within(screen.getByRole('toolbar', { name: '1 selected' })).getByRole('button', { name: 'Export' })).toBeTruthy();
  });

  it('shows the same page read-only: a notice, no actions, no checkboxes', () => {
    perms = permissionsFor('VIEWER', {});
    render(<OrganisationPage />);
    expect(screen.getByText(/maintained by LEC/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Template' })).toBeNull();
    expect(screen.queryByText('Add from EMS')).toBeNull();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
  });

  it('lets only an ADMIN change the Budget Team, with a warning when it differs from EMS', async () => {
    perms = permissionsFor('APPROVER', { 'master.org.edit': 'DEPT' });
    render(<OrganisationPage />);
    fireEvent.click(rowOf('Bonding'));
    expect((screen.getByLabelText('Budget Team code') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('Only an ADMIN changes the Budget Team.')).toBeTruthy();
    cleanup();

    perms = permissionsFor('ADMIN', { 'master.budget.edit': 'ALL' });
    render(<OrganisationPage />);
    fireEvent.click(rowOf('Bonding'));
    fireEvent.change(screen.getByLabelText('Budget Team code'), { target: { value: '70002' } });
    expect(screen.getByRole('status').textContent).toContain('Differs from the EMS budget department');
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(masterApi.setBudget).toHaveBeenCalledWith('token', 'parts', 'P1', { budget_code: '70002', budget_name: 'Assembly Team 1' }));
    expect(reload).toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('Saved Bonding');
  });

  it('fills the Budget Team name of a typed code and picks where a team belongs', async () => {
    departments = [{ code: 'D1', name: 'Assembly' }];
    perms = permissionsFor('ADMIN', { 'master.org.edit': 'ALL', 'master.budget.edit': 'ALL' });
    render(<OrganisationPage />);
    fireEvent.click(rowOf('Assembly Team 1'));
    const code = screen.getByLabelText('Budget Team code');
    fireEvent.change(code, { target: { value: 'u1' } });
    fireEvent.blur(code);
    await waitFor(() => expect((screen.getByLabelText('Budget Team name') as HTMLInputElement).value).toBe('Bonding Unit A'));

    fireEvent.change(screen.getByLabelText('Belongs to'), { target: { value: 'D1' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(saveBatch).toHaveBeenCalledWith('teams', [expect.objectContaining({ id: 'T1', dept_code: 'D1', budget_code: null })], []),
    );
    expect(masterApi.setBudget).toHaveBeenCalledWith('token', 'teams', 'T1', { budget_code: 'u1', budget_name: 'Bonding Unit A' });
  });

  it('edits the processes of a part that has no unit', async () => {
    parts = [part, { code: 'P2', name: 'Packing', team: 'T1', processes: [], active: true }];
    render(<OrganisationPage />);
    fireEvent.click(rowOf('Packing'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Processes' })).getByText('Die bond'));
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(saveBatch).toHaveBeenCalledWith('parts', [expect.objectContaining({ code: 'P2', processes: ['DB'], budget_code: null })], []),
    );
  });

  it("edits a unit's processes and shows a part's as derived", async () => {
    render(<OrganisationPage />);
    fireEvent.click(rowOf('Bonding'));
    expect(screen.getByText('Derived from the processes of its units: edit them on the units.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Close'));
    fireEvent.click(rowOf('Bonding A'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Processes' })).getByText('Die bond'));
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(saveBatch).toHaveBeenCalledWith('units', [expect.objectContaining({ code: 'U1', processes: ['BD', 'DB'], budget_code: null, budget_name: null })], []),
    );
  });

  it('shows process names, not their codes', () => {
    render(<OrganisationPage />);
    expect(within(rowOf('Bonding')).getByText('Bond')).toBeTruthy();
    expect(within(rowOf('Bonding')).queryByText('BD')).toBeNull();
  });

  it('switches to the tree', () => {
    render(<OrganisationPage />);
    fireEvent.click(screen.getByRole('button', { name: /Tree/ }));
    expect(screen.getByRole('table', { name: 'Tree' })).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Fold or unfold Bonding'));
    expect(screen.queryByText('Bonding A')).toBeNull();
  });

  it('says when the organisation could not be loaded', () => {
    sync = { mode: 'error', error: 'API down', problems: [], saving: false };
    render(<OrganisationPage />);
    expect(screen.getByRole('alert').textContent).toContain('Could not load: API down');
    fireEvent.click(screen.getByText('Retry'));
    expect(reload).toHaveBeenCalled();
  });

  it("shows the screen's section tabs on its toolbar when given, else its own tab", () => {
    const onChange = vi.fn();
    const tabs = [{ id: 'organisation', label: 'Org' }, { id: 'people', label: 'Staff' }];
    render(<OrganisationPage sections={{ tabs, active: 'organisation', onChange, ariaLabel: 'Sections' }} />);
    const line = screen.getByRole('tablist', { name: 'Sections' });
    expect(within(line).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Org', 'Staff']);
    fireEvent.click(within(line).getByRole('tab', { name: 'Staff' }));
    expect(onChange).toHaveBeenCalledWith('people');
    cleanup();
    render(<OrganisationPage />);
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Organisation']);
  });
});
