import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { permissionsFor } from '../../../utils/permissions';
import { ApiError } from '../../../services/procurementApi';
import type { OrgNodeOut } from '../../../services/orgApi';
import { OrganisationPage } from './OrganisationPage';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
let perms = permissionsFor('LEC');
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('../../../context/ProcurementContext', () => ({ useProcurement: () => ({ currentTeam: 'ANY', currentProcess: 'ANY', teamsList: [] }) }));
vi.mock('../../common/Toast', () => ({ useToast: () => vi.fn() }));
const getToken = () => 'tok';
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
const processes = [
  { code: 'PA', name: 'Press', active: true },
  { code: 'PB', name: 'Bond', active: true },
];
const reload = vi.fn(async () => undefined);
vi.mock('../../../context/MasterDataContext', () => ({ useMasterData: () => ({ processes, reload }) }));
const list = vi.fn();
const save = vi.fn();
const search = vi.fn();
vi.mock('../../../services/masterApi', () => ({ departmentsApi: { search: (...a: unknown[]) => search(...a) } }));
const download = vi.fn();
vi.mock('../../../hooks/useDownloadTable', () => ({ useDownloadTable: () => download }));
vi.mock('../../../services/orgApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/orgApi')>()),
  orgApi: { list: (...a: unknown[]) => list(...a), save: (...a: unknown[]) => save(...a) },
}));

const node = (code: string, level: OrgNodeOut['level'], parent: string | null, own: string[] = []): OrgNodeOut => ({
  code, level, parent_code: parent, ems_code: null, ems_name: '', budget_code: null, is_active: true, note: '',
  processes: own, own_processes: own, team_code: '', dept_code: '', effective_budget_code: '', updated_by: 'x',
  created_at: null, updated_at: `s-${code}`,
});
const TREE = [node('20001', 'PLANT', null), node('D1', 'DEPARTMENT', '20001'), node('T1', 'TEAM', 'D1', ['PA'])];

describe('OrganisationPage', () => {
  beforeEach(() => {
    perms = permissionsFor('LEC');
    list.mockResolvedValue({ items: TREE });
    save.mockResolvedValue({ created: [], updated: [], deleted: [] });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the tree from the server, plant to team', async () => {
    render(<OrganisationPage />);
    expect((await screen.findAllByTitle('T1')).length).toBeGreaterThan(0);
    expect(screen.getAllByTitle('20001').length).toBeGreaterThan(0);
    expect(screen.getByText('3 nodes')).toBeTruthy();
  });

  it('adds a part under a team and saves it in one batch', async () => {
    render(<OrganisationPage />);
    fireEvent.click((await screen.findAllByTitle('T1'))[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Add a Part below' }));
    const saveButton = screen.getByRole('button', { name: /Save \(1\)/ }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(true);
    expect(screen.getAllByText('Type the code.').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Code of the new Part'), { target: { value: 'p9 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Processes of P9' }));
    fireEvent.click(screen.getByLabelText('Press'));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(saveButton);
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith('tok', [expect.objectContaining({ code: 'P9', level: 'PART', parent_code: 'T1', processes: ['PA'] })], []),
    );
    expect(reload).toHaveBeenCalled();
  });

  it('marks a node and the nodes below it for deletion, and can keep them', async () => {
    render(<OrganisationPage />);
    fireEvent.click((await screen.findAllByTitle('D1'))[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete with the nodes below' }));
    expect(screen.getByRole('button', { name: /Save \(2\)/ })).toBeTruthy();
    fireEvent.click(screen.getAllByTitle('T1')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.getByRole('button', { name: /Save \(0\)/ })).toBeTruthy();
  });

  it('shows the server errors on their rows', async () => {
    save.mockRejectedValueOnce(
      new ApiError(422, 'ORG_INVALID', 'The organisation is not valid.', false, {
        errors: [{ key: 'T1', field: null, code: 'IN_USE', message: 'T1 is used by 2 people.' }],
      }),
    );
    render(<OrganisationPage />);
    fireEvent.click((await screen.findAllByTitle('T1'))[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete with the nodes below' }));
    fireEvent.click(screen.getByRole('button', { name: /Save \(1\)/ }));
    expect(await screen.findByText('T1 is used by 2 people.')).toBeTruthy();
    expect(screen.getByText(/Not saved: The organisation is not valid/)).toBeTruthy();
  });

  it('is read only without the edit rights', async () => {
    perms = permissionsFor('VIEWER');
    render(<OrganisationPage />);
    fireEvent.click((await screen.findAllByTitle('T1'))[0]);
    expect(screen.queryByRole('button', { name: /Import/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete with the nodes below' })).toBeNull();
  });

  it('adds EMS departments below a team as unsaved nodes', async () => {
    search.mockResolvedValue({
      departments: [
        { department_code: 'P5', name: 'Part five', department_id: '1', budget_code: 'T1', budget_name: '', enabled_flag: 'Y', hr_enabled_flag: 'Y' },
        { department_code: 'U5', name: 'Unit five', department_id: '2', budget_code: 'P5', budget_name: 'Part five', enabled_flag: 'Y', hr_enabled_flag: 'Y' },
      ],
    });
    render(<OrganisationPage />);
    fireEvent.click((await screen.findAllByTitle('T1'))[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Add a Part from EMS' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'five' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /Search EMS/ }));
    // Enabled departments come ticked.
    expect((await within(dialog).findByLabelText('Add P5') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add 2' }));
    expect(search).toHaveBeenCalledWith('tok', { department: 'five', departmentCode: '' });
    fireEvent.click(screen.getAllByTitle('P5')[0]);
    expect((screen.getByLabelText('Code of the new Part') as HTMLInputElement).value).toBe('P5');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getAllByTitle('U5')[0]);
    expect((screen.getByLabelText('Code of the new Unit') as HTMLInputElement).value).toBe('U5');
    expect(screen.getByRole('button', { name: /Save \(2\)/ })).toBeTruthy();
  });

  it('exports the tree with every column', async () => {
    render(<OrganisationPage />);
    await screen.findAllByTitle('T1');
    fireEvent.click(screen.getByRole('button', { name: /Spreadsheet/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Export/ }));
    const [name, rows] = download.mock.calls[0] as [string, string[][]];
    expect(name).toMatch(/^organisation_\d{8}-\d{4}\.xlsx$/);
    expect(rows[0]).toEqual(['Level', 'Code', 'EMS name', 'Belongs to', 'Department', 'Team', 'EMS code', 'Budget (own)', 'Budget spent', 'Processes', 'Active', 'Note', 'Updated by', 'Updated at']);
    expect(rows.slice(1).map((r) => r[1])).toEqual(['20001', 'D1', 'T1']);
  });
});
