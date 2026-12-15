import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DepartmentImportModal } from './DepartmentImportModal';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ session: null, getToken: () => 'token' }) }));
const saveBatch = vi.fn(async () => []);
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({ processes: [], parts: [], units: [], master: { teams: [] }, saveBatch }),
}));
vi.mock('../../../services/masterApi', async (orig) => {
  const real = await orig<typeof import('../../../services/masterApi')>();
  const team = {
    department_code: '70001', name: 'Assembly Technology Team 1', department_id: '1',
    budget_code: '', budget_name: '', enabled_flag: 'Y', hr_enabled_flag: 'Y',
  };
  return { ...real, departmentsApi: { search: vi.fn(async () => ({ departments: [team] })) } };
});

describe('DepartmentImportModal', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('has no typed name column and loads a department under its EMS name', async () => {
    render(<DepartmentImportModal onClose={() => undefined} onDone={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Department Code'), { target: { value: '70001' } });
    fireEvent.click(screen.getByRole('button', { name: /Search EMS/ }));
    await screen.findByText('Department Name - EMS');
    // Only the search box keeps that label; the grid has no typed name column.
    expect(screen.getAllByText('Department Name')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: /Load to system/ }));
    await waitFor(() => expect(saveBatch).toHaveBeenCalled());
    const [kind, rows] = saveBatch.mock.calls[0] as unknown as [string, { name: string }[]];
    expect(kind).toBe('teams');
    expect(rows[0].name).toBe('Assembly Technology Team 1');
  });
});
