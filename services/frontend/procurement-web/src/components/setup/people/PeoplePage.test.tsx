import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { permissionsFor, type Permissions } from '../../../utils/permissions';
import type { PersonnelMember, TeamConfig } from '../../../types/personnel';
import { personnelApi } from '../../../services/procurementApi';
import { PEOPLE_TEMPLATE } from './peopleImportFormat';
import { PeoplePage } from './PeoplePage';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
let session: object | null = { user: {} };
const getToken = () => 'token';
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ session, getToken }) }));
vi.mock('../../../services/procurementApi', async (orig) => {
  const real = await orig<typeof import('../../../services/procurementApi')>();
  return { ...real, personnelApi: { ...real.personnelApi, emsRefresh: vi.fn() } };
});
const emsRefresh = vi.mocked(personnelApi.emsRefresh);
let perms: Permissions;
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => perms }));
const notify = vi.fn();
const download = vi.fn();
vi.mock('../../../hooks/useDownloadTable', () => ({ useDownloadTable: () => download }));
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));
const confirm = vi.fn();
vi.mock('../../common/Confirm', () => ({ useConfirm: () => confirm }));
vi.mock('../../views/settings/EmsEmployeeSearchModal', () => ({ EmsEmployeeSearchModal: () => <div>EMS employee search</div> }));
const PASTE = 'Name\tEmployee no.\tTeam\nTran Thi Binh\tEMP-S009\tAssembly Team 1\t\t\t\tBD\tTECHNICIAN\nNo Team\tEMP-S010\tTeam X';

const team: TeamConfig = {
  id: 'T1', name: 'Assembly Team 1', code: '70001', leadName: '', leadEmployeeId: '', assignedProcesses: ['BD', 'DB', 'MD'], assignedLines: [], location: '', active: true,
};
const people: PersonnelMember[] = [
  { id: 'EMP-S001', employeeId: 'EMP-S001', name: 'Nguyen Van An', role: 'ENGINEER', process: 'BD', processes: ['BD'], team: 'Assembly Team 1', isActive: true, department: 'Bonding Unit A', part: 'P1' },
  { id: 'EMP-S002', employeeId: 'EMP-S002', name: 'Le Thi Cuc', role: 'TECHNICIAN', process: '', processes: [], team: 'Assembly Team 1', isActive: true },
  {
    id: 'EMP-S003', employeeId: 'EMP-S003', name: 'Pham Van Dung', role: 'LEC', process: 'MD', processes: ['BD', 'MD'], team: 'Assembly Team 1', isActive: false,
    email: 'dung.pham@example.com', phone: '0901', ssoId: 'dung_ops', appRole: 'APPROVER', source: 'EMS', emsSyncedAt: '2026-03-04T05:06:00',
  },
];
const updatePersonnel = vi.fn(async () => undefined);
const deletePersonnel = vi.fn(async () => undefined);
const importPersonnelFromExcel = vi.fn(async () => undefined);
const reloadPersonnel = vi.fn(async () => undefined);
let personnelError: string | null = null;
let personnelSource: 'server' | 'local' = 'server';
vi.mock('../../../context/ProcurementContext', () => ({
  useProcurement: () => ({
    personnelList: people, personnelSource, personnelError, reloadPersonnel, teamsList: [team], updatePersonnel, deletePersonnel, importPersonnelFromExcel,
  }),
}));
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({
    parts: [{ code: 'P1', name: 'Bonding', team: 'T1', processes: ['BD', 'DB'], active: true, department: 'Bonding Part' }],
    activeProcessCodes: ['BD', 'DB', 'MD'],
    processes: [],
  }),
}));

const rowOf = (name: string) => screen.getByText(name).closest('tr')!;

describe('PeoplePage', () => {
  beforeEach(() => {
    perms = permissionsFor('ADMIN', { 'personnel.edit': 'ALL' });
    session = { user: {} };
    personnelError = null;
    personnelSource = 'server';
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('filters by role chip, "No process" and find', () => {
    render(<PeoplePage />);
    expect(screen.getByText('3 of 3 people')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Technician/ }));
    expect(screen.getByText('1 of 3 people')).toBeTruthy();
    expect(screen.getByText('Le Thi Cuc')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^No process/ }));
    expect(screen.getByText('1 of 3 people')).toBeTruthy();
    fireEvent.click(screen.getByText('Reset'));
    fireEvent.change(screen.getByLabelText('Find in results'), { target: { value: 'dung' } });
    expect(screen.getByText('1 of 3 people')).toBeTruthy();
  });

  it('shows contact, roles with login, the process now and the source on two lines per row', () => {
    render(<PeoplePage />);
    const dung = within(rowOf('Pham Van Dung'));
    expect(dung.getByText('dung.pham@example.com')).toBeTruthy();
    expect(dung.getByText('0901')).toBeTruthy();
    expect(dung.getByText('LEC · dung_ops')).toBeTruthy();
    expect(dung.getByText('Now: MD')).toBeTruthy();
    expect(dung.getByText('EMS sync 2026-03-04')).toBeTruthy();
    const cuc = within(rowOf('Le Thi Cuc'));
    expect(cuc.getByText('No login')).toBeTruthy();
    expect(cuc.queryByText(/^Now:/)).toBeNull();
  });

  it('shows the part and department under the team, "—" without a part, and finds by part', () => {
    render(<PeoplePage />);
    expect(within(rowOf('Nguyen Van An')).getByText('Bonding · Bonding Unit A')).toBeTruthy();
    expect(within(rowOf('Le Thi Cuc')).getByTitle('—')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Find in results'), { target: { value: 'P1' } });
    expect(screen.getByText('1 of 3 people')).toBeTruthy();
  });

  it("without a part, the drawer says so and offers the team's processes", () => {
    render(<PeoplePage />);
    fireEvent.click(rowOf('Le Thi Cuc'));
    expect(screen.getByText('No part: the whole team')).toBeTruthy();
    expect(screen.getByText('No part: processes of the team.')).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Processes' })).getByText('MD')).toBeTruthy();
  });

  it('finds by e-mail and by login name', () => {
    render(<PeoplePage />);
    fireEvent.change(screen.getByLabelText('Find in results'), { target: { value: 'dung.pham@' } });
    expect(screen.getByText('1 of 3 people')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Find in results'), { target: { value: 'DUNG_OPS' } });
    expect(screen.getByText('1 of 3 people')).toBeTruthy();
  });

  it("edits a person: processes limited to their part's, role and team saved", async () => {
    render(<PeoplePage />);
    fireEvent.click(rowOf('Nguyen Van An'));
    expect(screen.getByText('Bonding')).toBeTruthy();
    expect(screen.getByText(/^Set in Users & roles/)).toBeTruthy();
    expect(screen.getByText('Processes of part Bonding.')).toBeTruthy();
    const group = screen.getByRole('group', { name: 'Processes' });
    expect(within(group).queryByText('MD')).toBeNull();
    fireEvent.click(within(group).getByText('DB'));
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'TECHNICIAN' } });
    fireEvent.change(screen.getByLabelText('Process now'), { target: { value: 'DB' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(updatePersonnel).toHaveBeenCalledWith('EMP-S001', { team: 'Assembly Team 1', role: 'TECHNICIAN', processes: ['BD', 'DB'], process: 'DB' }),
    );
    expect(notify).toHaveBeenCalledWith('Saved Nguyen Van An');
  });

  it('keeps the drawer open with the error when the save is refused', async () => {
    updatePersonnel.mockRejectedValueOnce(new Error('Process outside the part'));
    render(<PeoplePage />);
    fireEvent.click(rowOf('Nguyen Van An'));
    fireEvent.click(screen.getByText('Save'));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Process outside the part');
  });

  it('removes the selected people after a danger confirm', async () => {
    confirm.mockResolvedValueOnce(true);
    render(<PeoplePage />);
    fireEvent.click(within(rowOf('Le Thi Cuc')).getByRole('checkbox'));
    fireEvent.click(within(screen.getByRole('toolbar')).getByText('Delete'));
    await waitFor(() => expect(deletePersonnel).toHaveBeenCalledWith('EMP-S002'));
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ danger: true }));
    expect(notify).toHaveBeenCalledWith('Removed 1 people');
  });

  it('adds from EMS', () => {
    render(<PeoplePage />);
    fireEvent.click(screen.getByRole('button', { name: /Add from EMS/ }));
    expect(screen.getByText('EMS employee search')).toBeTruthy();
  });

  it('imports a pasted table: previews each line with its errors, saves the valid rows', async () => {
    render(<PeoplePage />);
    fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    expect(screen.getByRole('dialog', { name: 'Import people' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Pasted table'), { target: { value: PASTE } });
    fireEvent.click(screen.getByText('Check rows'));
    expect(screen.getByText('1 new')).toBeTruthy();
    expect(screen.getByText('1 error')).toBeTruthy();
    expect(screen.getByText('team "Team X" is not in Settings > Organisation')).toBeTruthy();
    expect(screen.getByText('Download rows with errors (1)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Import 1 people/ }));
    await waitFor(() => expect(importPersonnelFromExcel).toHaveBeenCalledWith([expect.objectContaining({ employeeId: 'EMP-S009', role: 'TECHNICIAN' })]));
    expect(notify).toHaveBeenCalledWith('Imported 1 people; 1 rows left out.', { tone: 'warning' });
    expect(screen.queryByRole('dialog', { name: 'Import people' })).toBeNull();
  });

  it('orders the toolbar Export, Template, Import, Refresh from EMS, Add from EMS (primary, last)', () => {
    render(<PeoplePage />);
    const names = ['Export', 'Template', 'Import', 'Refresh from EMS', 'Add from EMS'];
    const buttons = screen.getAllByRole('button').filter((b) => names.includes(b.textContent?.trim() ?? ''));
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(names);
    expect(buttons[4].className).toContain('bg-blue-600');
    expect(buttons.slice(0, 4).every((b) => !b.className.includes('bg-blue-600'))).toBe(true);
  });

it('downloads the people template from the toolbar, the same file as in the import dialog', () => {
    render(<PeoplePage />);
    fireEvent.click(screen.getByRole('button', { name: /^Template$/ }));
    expect(download).toHaveBeenCalledWith(expect.stringMatching(/^people_template_\d{8}-\d{4}\.xlsx$/), PEOPLE_TEMPLATE, 'Import people');
    fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Import people' })).getByRole('button', { name: /^Download template$/ }));
    expect(download).toHaveBeenLastCalledWith(expect.stringMatching(/^people_template_\d{8}-\d{4}\.xlsx$/), PEOPLE_TEMPLATE, 'Import people');
  });

  it('keeps the import open with the error when the save is refused', async () => {
    importPersonnelFromExcel.mockRejectedValueOnce(new Error('API down'));
    render(<PeoplePage />);
    fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));
    fireEvent.change(screen.getByLabelText('Pasted table'), { target: { value: PASTE } });
    fireEvent.click(screen.getByText('Check rows'));
    fireEvent.click(screen.getByRole('button', { name: /Import 1 people/ }));
    expect((await screen.findByRole('alert')).textContent).toBe('Not imported: API down');
  });

  it('refreshes the people from EMS and says what changed', async () => {
    emsRefresh.mockResolvedValueOnce({ departments: ['70001'], updated: ['EMP-S001'], not_found: [], directory_synced_at: null });
    render(<PeoplePage />);
    fireEvent.click(screen.getByRole('button', { name: /Refresh from EMS/ }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('EMS directory (—): 1 updated, 0 not in it. Departments to sync: 70001.'));
    expect(emsRefresh).toHaveBeenCalledWith('token');
    expect(reloadPersonnel).toHaveBeenCalled();
  });

  it('says when the refresh from EMS fails', async () => {
    emsRefresh.mockRejectedValueOnce(new Error('EMS down'));
    render(<PeoplePage />);
    fireEvent.click(screen.getByRole('button', { name: /Refresh from EMS/ }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Refresh from EMS failed: Error: EMS down', { tone: 'warning' }));
  });

  it('offers Refresh from EMS only signed in with the list on the server', () => {
    personnelSource = 'local';
    render(<PeoplePage />);
    expect(screen.queryByRole('button', { name: /Refresh from EMS/ })).toBeNull();
    cleanup();
    personnelSource = 'server';
    session = null;
    render(<PeoplePage />);
    expect(screen.queryByRole('button', { name: /Refresh from EMS/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Add from EMS/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Import$/ })).toBeTruthy();
  });

  it('exports the selected people from the selection bar', () => {
    render(<PeoplePage />);
    fireEvent.click(within(rowOf('Le Thi Cuc')).getByRole('checkbox'));
    expect(within(screen.getByRole('toolbar')).getByRole('button', { name: /^Export$/ })).toBeTruthy();
  });

  it('is read-only without personnel.edit: notice, no actions, no checkboxes, drawer without save', () => {
    perms = permissionsFor('VIEWER', {});
    render(<PeoplePage />);
    expect(screen.getByText(/maintained by ADMIN/)).toBeTruthy();
    expect(screen.queryByText('Add from EMS')).toBeNull();
    expect(screen.queryByText('Refresh from EMS')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Import$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Template$/ })).toBeNull();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    fireEvent.click(rowOf('Nguyen Van An'));
    expect(screen.queryByText('Save')).toBeNull();
  });

  it('says when people could not be loaded', () => {
    personnelError = 'API down';
    render(<PeoplePage />);
    expect(screen.getByRole('alert').textContent).toContain('Could not load: API down');
  });

  it("shows the screen's section tabs on its toolbar when given, else its own tab", () => {
    const onChange = vi.fn();
    const tabs = [{ id: 'organisation', label: 'Org' }, { id: 'people', label: 'Staff' }];
    render(<PeoplePage sections={{ tabs, active: 'people', onChange, ariaLabel: 'Sections' }} />);
    const line = screen.getByRole('tablist', { name: 'Sections' });
    expect(within(line).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Org', 'Staff']);
    fireEvent.click(within(line).getByRole('tab', { name: 'Org' }));
    expect(onChange).toHaveBeenCalledWith('organisation');
    cleanup();
    render(<PeoplePage />);
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['People']);
  });
});
