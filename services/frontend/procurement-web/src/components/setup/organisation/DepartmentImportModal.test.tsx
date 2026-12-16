import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DepartmentImportModal } from './DepartmentImportModal';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ session: null, getToken: () => 'token' }) }));
const saveBatch = vi.fn(async () => []);
let parts: { code: string; name: string; processes: string[]; active: boolean }[] = [];
let units: { code: string; name: string; part: string; processes: string[]; active: boolean }[] = [];
const processes = [{ code: 'POL', name: 'Polish', sortOrder: 1, active: true }];
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({ processes, parts, units, master: { teams: [] }, saveBatch }),
}));
let found: Record<string, string>[] = [];
vi.mock('../../../services/masterApi', async (orig) => {
  const real = await orig<typeof import('../../../services/masterApi')>();
  return { ...real, departmentsApi: { search: vi.fn(async () => ({ departments: found })) } };
});

const dept = (code: string, name: string, budget = '') => ({
  department_code: code, name, department_id: code, budget_code: budget, budget_name: '', enabled_flag: 'Y', hr_enabled_flag: 'Y',
});
const search = async (code: string) => {
  render(<DepartmentImportModal onClose={() => undefined} onDone={() => undefined} />);
  fireEvent.change(screen.getByLabelText('Department Code'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: /Search EMS/ }));
  await screen.findByText('Department Name - EMS');
};

describe('DepartmentImportModal', () => {
  beforeEach(() => {
    units = [];
    parts = [];
    found = [dept('70001', 'Assembly Technology Team 1')];
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('has no typed name column and loads a department under its EMS name', async () => {
    await search('70001');
    // Only the search box keeps that label; the grid has no typed name column.
    expect(screen.getAllByText('Department Name')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: /Load to system/ }));
    await waitFor(() => expect(saveBatch).toHaveBeenCalled());
    const [kind, rows] = saveBatch.mock.calls[0] as unknown as [string, { name: string }[]];
    expect(kind).toBe('teams');
    expect(rows[0].name).toBe('Assembly Technology Team 1');
  });

  it("keeps a unit's processes when it is loaded again", async () => {
    units = [{ code: '62328', name: 'Unit B2', part: '62729', processes: ['POL'], active: true }];
    found = [dept('62729', 'SITE-A Assy PE Part'), dept('62328', 'SITE-A Assy PE Unit B2', '62729')];
    await search('62328');
    fireEvent.click(screen.getByRole('button', { name: /Load to system/ }));
    await waitFor(() => expect(saveBatch).toHaveBeenCalledWith('units', [expect.objectContaining({ code: '62328', processes: ['POL'] })], []));
  });

  it('keeps the processes of a part that has no unit', async () => {
    parts = [{ code: '62729', name: 'Part', processes: ['POL'], active: true }];
    found = [dept('62729', 'SITE-A Assy PE Part')];
    await search('62729');
    fireEvent.click(screen.getByRole('button', { name: /Load to system/ }));
    await waitFor(() => expect(saveBatch).toHaveBeenCalledWith('parts', [expect.objectContaining({ code: '62729', processes: ['POL'] })], []));
  });
});
