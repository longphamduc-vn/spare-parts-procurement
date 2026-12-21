import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { permissionsFor } from '../../../utils/permissions';
import { ProcessesPage } from './ProcessesPage';
import { parseProcessImport } from './processDraft';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
let perms = permissionsFor('ADMIN', { 'master.process_line.edit': 'ALL' });
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('../../../context/ProcurementContext', () => ({ useProcurement: () => ({ currentTeam: 'ANY', currentProcess: 'ANY', teamsList: [] }) }));
vi.mock('../../common/Toast', () => ({ useToast: () => vi.fn() }));
vi.mock('../../../hooks/useDownloadTable', () => ({ useDownloadTable: () => vi.fn() }));
const saveBatch = vi.fn(async () => [] as { key: string; field: string | null; code: string; message: string }[]);
const processes = [
  { code: 'BOND', name: 'Bond', active: true, updatedBy: 'VH000001', updatedAt: '2026-12-19T08:00:00+00:00' },
  { code: 'PACK', name: 'Pack', active: true },
];
const usage = { process: new Map([['BOND', { lines: 1, teams: 0, emNos: 2 }]]) };
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({ processes, usage, saveBatch, sync: { mode: 'server', error: null, problems: [], saving: false } }),
}));

describe('ProcessesPage', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    perms = permissionsFor('ADMIN', { 'master.process_line.edit': 'ALL' });
  });

  it('lists the catalog by code with who saved it, and keeps a process in use from being deleted', () => {
    render(<ProcessesPage />);
    expect(screen.getByText('1 lines · 0 teams · 2 EM No')).toBeTruthy();
    expect(screen.getByText('VH000001')).toBeTruthy();
    fireEvent.click(screen.getByText('BOND'));
    expect((screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByText('PACK'));
    expect((screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('keeps edits, a new process and a deletion on screen, then saves them in one batch', async () => {
    render(<ProcessesPage />);
    fireEvent.click(screen.getByText('PACK'));
    fireEvent.change(screen.getByLabelText('Name of PACK'), { target: { value: 'Packing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: /New process/ }));
    fireEvent.change(screen.getByLabelText('Name of New process'), { target: { value: 'Bond' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: /Save \(2\)/ }));
    await waitFor(() =>
      expect(saveBatch).toHaveBeenCalledWith(
        'processes',
        [
          { code: 'BOND2', name: 'Bond', is_active: true, note: '' },
          { code: 'PACK', name: 'Packing', is_active: true, note: '' },
        ],
        [],
      ),
    );
  });

  it('blocks the save while a new process has no name', () => {
    render(<ProcessesPage />);
    fireEvent.click(screen.getByRole('button', { name: /New process/ }));
    expect(screen.getAllByText('Type a name.').length).toBeGreaterThan(0);
    expect((screen.getByRole('button', { name: /Save \(1\)/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('is read only without the edit right', () => {
    perms = permissionsFor('VIEWER');
    render(<ProcessesPage />);
    expect(screen.queryByRole('button', { name: /New process/ })).toBeNull();
    fireEvent.click(screen.getByText('BOND'));
    expect((screen.getByLabelText('Name of BOND') as HTMLInputElement).disabled).toBe(true);
  });
});

describe('parseProcessImport', () => {
  it('reads the export layout in either language and marks bad rows', () => {
    const rows = parseProcessImport('Mã\tTên\tHoạt động\nPA\tPress\tY\n\tBond\tN\nPA\t\tmaybe');
    expect(rows?.map((r) => [r.code, r.name, r.active, r.problems])).toEqual([
      ['PA', 'Press', true, ['DUPLICATE']],
      ['', 'Bond', false, []],
      ['PA', '', null, ['NAME_REQUIRED', 'ACTIVE_UNKNOWN', 'DUPLICATE']],
    ]);
    expect(parseProcessImport('Code\tNote\nPA\tx')).toBeNull();
  });
});
