import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { permissionsFor, type Permissions } from '../../../utils/permissions';
import type { PersonnelMember } from '../../../types/personnel';
import type { OrgNodeOut } from '../../../services/orgApi';
import { PeoplePage } from './PeoplePage';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
const session = { user: {} };
const getToken = () => 'token';
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ session, getToken }) }));
const saveBatch = vi.fn();
vi.mock('../../../services/procurementApi', async (orig) => {
  const real = await orig<typeof import('../../../services/procurementApi')>();
  return { ...real, personnelApi: { ...real.personnelApi, saveBatch: (...a: unknown[]) => saveBatch(...a), emsRefresh: vi.fn() } };
});
const node = (code: string, level: OrgNodeOut['level'], parent: string | null, processes: string[]): OrgNodeOut => ({
  code, level, parent_code: parent, ems_code: null, ems_name: `${level} ${code}`, budget_code: null, is_active: true, note: '',
  processes, own_processes: processes, team_code: level === 'PLANT' ? '' : 'T1', dept_code: '', effective_budget_code: '', updated_by: '',
  created_at: null, updated_at: null,
});
const ORG = [node('PL', 'PLANT', null, []), node('T1', 'TEAM', 'PL', ['PA', 'PB']), node('P1', 'PART', 'T1', ['PA'])];
vi.mock('../../../services/orgApi', async (orig) => ({
  ...(await orig<typeof import('../../../services/orgApi')>()),
  orgApi: { list: async () => ({ items: ORG }) },
}));
let perms: Permissions;
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => perms }));
const notify = vi.fn();
const download = vi.fn();
vi.mock('../../../hooks/useDownloadTable', () => ({ useDownloadTable: () => download }));
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));

const people: PersonnelMember[] = [
  { id: 'EMP-S001', employeeId: 'EMP-S001', name: 'Nguyen Van An', role: 'REQUESTOR', process: 'PA', processes: ['PA'], team: 'T1', part: 'P1', isActive: true },
  { id: 'EMP-S002', employeeId: 'EMP-S002', name: 'Le Thi Cuc', role: 'VIEWER', process: '', processes: [], team: 'T1', isActive: true, duties: ['QUOTE'] },
  { id: 'EMP-S003', employeeId: 'EMP-S003', name: 'Pham Van Dung', role: 'LEC', process: 'PB', processes: ['PB'], team: '', isActive: false },
];
const reloadPersonnel = vi.fn(async () => undefined);
vi.mock('../../../context/ProcurementContext', () => ({
  useProcurement: () => ({
    personnelList: people, personnelSource: 'server', personnelError: null, reloadPersonnel, teamsList: [], currentTeam: 'ANY', currentProcess: 'ANY',
  }),
}));
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({ processes: [{ code: 'PA', name: 'Press', active: true }, { code: 'PB', name: 'Bond', active: true }], activeProcessCodes: ['PA', 'PB'] }),
}));

const grid = () => screen.getByRole('table', { name: 'People' });
const rowOf = (name: string) => within(grid()).getByText(name).closest('tr')!;

describe('PeoplePage', () => {
  beforeEach(() => {
    perms = permissionsFor('ADMIN', { 'personnel.edit': 'ALL' });
    saveBatch.mockResolvedValue({ created: [], updated: [], deleted: [] });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('lists one row per person and filters with the chips and the find', async () => {
    render(<PeoplePage />);
    expect(await within(grid()).findByText('Nguyen Van An')).toBeTruthy();
    expect(within(grid()).getAllByRole('row')).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: /^No team/ }));
    expect(within(grid()).getByText('Pham Van Dung')).toBeTruthy();
    expect(within(grid()).queryByText('Nguyen Van An')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^All/ }));
    fireEvent.change(screen.getByLabelText('Find in results'), { target: { value: 'cuc' } });
    expect(within(grid()).getAllByRole('row')).toHaveLength(2);
  });

  it('keeps edits and deletions on screen, then saves them in one batch', async () => {
    render(<PeoplePage />);
    fireEvent.click(await within(grid()).findByText('Nguyen Van An'));
    fireEvent.change(screen.getByLabelText('Role of Nguyen Van An'), { target: { value: 'LEC' } });
    fireEvent.click(screen.getByLabelText('Nguyen Van An is a lead'));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(within(grid()).getByText('Le Thi Cuc'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: /Save \(2\)/ }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('People saved'));
    expect(saveBatch).toHaveBeenCalledWith('token', [expect.objectContaining({ employee_no: 'EMP-S001', role: 'LEC', is_lead: true, team: 'T1', part: 'P1' })], ['EMP-S002']);
    expect(reloadPersonnel).toHaveBeenCalled();
  });

  it('marks the rows the server refuses and keeps the changes', async () => {
    const { ApiError } = await import('../../../services/procurementApi');
    saveBatch.mockRejectedValueOnce(new ApiError(422, 'PERSONNEL_INVALID', 'refused', false, { errors: [{ key: 'EMP-S001', field: 'role', code: 'X', message: 'Not allowed' }] }));
    render(<PeoplePage />);
    fireEvent.click(await within(grid()).findByText('Nguyen Van An'));
    fireEvent.change(screen.getByLabelText('Role of Nguyen Van An'), { target: { value: 'LEC' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: /Save \(1\)/ }));
    expect(await screen.findByText(/Not allowed/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Save \(1\)/ })).toBeTruthy();
    expect(notify).not.toHaveBeenCalled();
  });

  it('has an Excel menu (export, template, import) and an EMS menu', async () => {
    render(<PeoplePage />);
    await within(grid()).findByText('Nguyen Van An');
    fireEvent.click(screen.getByRole('button', { name: /Spreadsheet/ }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent?.trim())).toEqual(['Export', 'Template', 'Import']);
    fireEvent.click(screen.getByRole('menuitem', { name: /Template/ }));
    expect(download).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /EMS/ })).toBeTruthy();
  });

  it('is read only without personnel.edit: export only, no checkboxes, no save', async () => {
    perms = permissionsFor('VIEWER');
    render(<PeoplePage />);
    fireEvent.click(await within(grid()).findByText('Nguyen Van An'));
    expect(screen.queryByRole('button', { name: /Save/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /EMS/ })).toBeNull();
    expect(within(grid()).queryByLabelText('Select Nguyen Van An')).toBeNull();
    expect((screen.getByLabelText('Role of Nguyen Van An') as HTMLSelectElement).disabled).toBe(true);
  });
});
