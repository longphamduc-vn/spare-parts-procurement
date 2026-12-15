import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { permissionsFor } from '../../../utils/permissions';
import { ProcessesPage } from './ProcessesPage';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
const perms = permissionsFor('ADMIN', { 'master.process_line.edit': 'ALL' });
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('../../common/Toast', () => ({ useToast: () => vi.fn() }));
const saveBatch = vi.fn(async () => []);
const processes = [
  { code: 'BOND', name: 'Bond', sortOrder: 1, active: true },
  { code: 'PACK', name: 'Pack', sortOrder: 2, active: true },
];
const usage = { process: new Map([['BOND', { lines: 1, teams: 0, emNos: 2 }]]) };
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({ processes, usage, saveBatch, sync: { mode: 'server', error: null, problems: [], saving: false } }),
}));

describe('ProcessesPage', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('lists names without codes and adds a process under a code made from its name', async () => {
    render(<ProcessesPage />);
    expect(screen.getByText('1 lines · 0 teams · 2 EM No')).toBeTruthy();
    expect(screen.queryByText('BOND')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /New process/ }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Bond' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(saveBatch).toHaveBeenCalledWith('processes', [expect.objectContaining({ code: 'BOND2', name: 'Bond', sort_order: 3 })], []),
    );
  });

  it('keeps a process in use from being deleted', () => {
    render(<ProcessesPage />);
    fireEvent.click(screen.getByText('Bond'));
    expect((screen.getByRole('button', { name: /Delete/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
