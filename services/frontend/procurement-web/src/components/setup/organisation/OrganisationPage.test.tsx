import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { permissionsFor } from '../../../utils/permissions';
import { ApiError } from '../../../services/procurementApi';
import type { OrgNodeOut } from '../../../services/orgApi';
import { OrganisationPage } from './OrganisationPage';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
let perms = permissionsFor('APPROVER');
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('../../common/Toast', () => ({ useToast: () => vi.fn() }));
const getToken = () => 'tok';
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
const processes = [
  { code: 'PA', name: 'Press', sortOrder: 1, active: true },
  { code: 'PB', name: 'Bond', sortOrder: 2, active: true },
];
const reload = vi.fn(async () => undefined);
vi.mock('../../../context/MasterDataContext', () => ({ useMasterData: () => ({ processes, reload }) }));
const list = vi.fn();
const save = vi.fn();
vi.mock('../../../services/orgApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/orgApi')>()),
  orgApi: { list: (...a: unknown[]) => list(...a), save: (...a: unknown[]) => save(...a) },
}));

const node = (code: string, level: OrgNodeOut['level'], parent: string | null, own: string[] = []): OrgNodeOut => ({
  code, level, parent_code: parent, ems_code: null, budget_code: null, is_active: true, note: '',
  processes: own, own_processes: own, team_code: '', dept_code: '', effective_budget_code: '', updated_by: 'x',
  created_at: null, updated_at: `s-${code}`,
});
const TREE = [node('20001', 'PLANT', null), node('D1', 'DEPARTMENT', '20001'), node('T1', 'TEAM', 'D1', ['PA'])];

describe('OrganisationPage', () => {
  beforeEach(() => {
    perms = permissionsFor('APPROVER');
    list.mockResolvedValue({ items: TREE });
    save.mockResolvedValue({ created: [], updated: [], deleted: [] });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the tree from the server, plant to team', async () => {
    render(<OrganisationPage />);
    expect(await screen.findByTitle('T1')).toBeTruthy();
    expect(screen.getByTitle('20001')).toBeTruthy();
    expect(screen.getByText('3 nodes')).toBeTruthy();
  });

  it('adds a part under a team and saves it in one batch', async () => {
    render(<OrganisationPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a Part below T1' }));
    const saveButton = screen.getByRole('button', { name: /Save \(1\)/ }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(true);
    expect(screen.getByText('Type the code.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Code of the new Part'), { target: { value: 'p9 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Press' }));
    fireEvent.click(saveButton);
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith('tok', [expect.objectContaining({ code: 'P9', level: 'PART', parent_code: 'T1', processes: ['PA'] })], []),
    );
    expect(reload).toHaveBeenCalled();
  });

  it('marks a node and the nodes below it for deletion, and can keep them', async () => {
    render(<OrganisationPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete D1' }));
    expect(screen.getByRole('button', { name: /Save \(2\)/ })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Keep it' })[1]);
    expect(screen.getByRole('button', { name: /Save \(0\)/ })).toBeTruthy();
  });

  it('shows the server errors on their rows', async () => {
    save.mockRejectedValueOnce(
      new ApiError(422, 'ORG_INVALID', 'The organisation is not valid.', false, {
        errors: [{ key: 'T1', field: null, code: 'IN_USE', message: 'T1 is used by 2 people.' }],
      }),
    );
    render(<OrganisationPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete T1' }));
    fireEvent.click(screen.getByRole('button', { name: /Save \(1\)/ }));
    expect(await screen.findByText('T1 is used by 2 people.')).toBeTruthy();
    expect(screen.getByText(/Not saved: The organisation is not valid/)).toBeTruthy();
  });

  it('is read only without the edit rights', async () => {
    perms = permissionsFor('VIEWER');
    render(<OrganisationPage />);
    await screen.findByTitle('T1');
    expect(screen.queryByRole('button', { name: 'Add plant' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete T1' })).toBeNull();
  });
});
