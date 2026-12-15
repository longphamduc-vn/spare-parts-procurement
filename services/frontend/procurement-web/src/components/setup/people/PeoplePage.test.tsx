import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { permissionsFor, type Permissions } from '../../../utils/permissions';
import type { PersonnelMember, TeamConfig } from '../../../types/personnel';
import { PeoplePage } from './PeoplePage';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
let session: object | null = { user: {} };
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ session }) }));
let perms: Permissions;
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => perms }));
const notify = vi.fn();
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));
const confirm = vi.fn();
vi.mock('../../common/Confirm', () => ({ useConfirm: () => confirm }));
vi.mock('../../views/settings/EmsEmployeeSearchModal', () => ({ EmsEmployeeSearchModal: () => <div>EMS employee search</div> }));
const EXCEL = 'Tran Thi Binh\tEMP-S009\tAssembly Team 1\tbinh@example.com\t\t\tBD\tTECHNICIAN';
vi.mock('../../views/settings/PersonnelExcelImportModal', () => ({
  PersonnelExcelImportModal: (p: { isOpen: boolean; setRawText: (s: string) => void; onImport: () => void; parseError: string | null }) =>
    p.isOpen ? (
      <div>
        <button type="button" onClick={() => p.setRawText(EXCEL)}>fill</button>
        <button type="button" onClick={p.onImport}>import rows</button>
        {p.parseError}
      </div>
    ) : null,
}));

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
vi.mock('../../../context/ProcurementContext', () => ({
  useProcurement: () => ({ personnelList: people, personnelError, reloadPersonnel, teamsList: [team], updatePersonnel, deletePersonnel, importPersonnelFromExcel }),
}));
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({
    parts: [{ code: 'P1', name: 'Bonding', team: 'T1', processes: ['BD', 'DB'], active: true, department: 'Bonding Part' }],
    activeProcessCodes: ['BD', 'DB', 'MD'],
  }),
}));

const rowOf = (name: string) => screen.getByText(name).closest('tr')!;

describe('PeoplePage', () => {
  beforeEach(() => {
    perms = permissionsFor('ADMIN', { 'personnel.edit': 'ALL' });
    session = { user: {} };
    personnelError = null;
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

  it('adds from EMS and imports a pasted Excel table', async () => {
    render(<PeoplePage />);
    fireEvent.click(screen.getByText('Add from EMS'));
    expect(screen.getByText('EMS employee search')).toBeTruthy();
    fireEvent.click(screen.getByText('Import from Excel'));
    fireEvent.click(screen.getByText('fill'));
    fireEvent.click(screen.getByText('import rows'));
    await waitFor(() => expect(importPersonnelFromExcel).toHaveBeenCalledWith([expect.objectContaining({ employeeId: 'EMP-S009', role: 'TECHNICIAN' })]));
  });

  it('is read-only without personnel.edit: notice, no actions, no checkboxes, drawer without save', () => {
    perms = permissionsFor('VIEWER', {});
    render(<PeoplePage />);
    expect(screen.getByText(/maintained by ADMIN/)).toBeTruthy();
    expect(screen.queryByText('Add from EMS')).toBeNull();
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
