import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { poLine } from '../../test/poLine';

const getToken = () => 'token';
const api = vi.hoisted(() => ({ lines: vi.fn(), correct: vi.fn(), ignore: vi.fn(), importCorrections: vi.fn() }));
const perms = vi.hoisted(() => ({ readEmsPo: true, correctEmsPo: true, ignoreEmsPo: true }));
const notify = vi.fn();
const download = vi.fn();

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t, toggleLanguage: () => undefined }) };
});
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
vi.mock('../../hooks/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('../common/Toast', () => ({ useToast: () => notify }));
vi.mock('../../hooks/useDownloadTable', () => ({ useDownloadTable: () => download }));
vi.mock('../../services/emsPoApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/emsPoApi')>()),
  emsPoApi: api,
}));

import { PoLinesTab } from './PoLinesTab';

const line = poLine;

const sections = { tabs: [{ id: 'po-lines', label: 'EMS PO lines' }], active: 'po-lines', onChange: vi.fn() };
const renderPage = () => render(<PoLinesTab sections={sections} />);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  perms.readEmsPo = true;
  perms.correctEmsPo = true;
});

describe('PoLinesTab lines', () => {
  it('reads the open lines and shows their status', async () => {
    api.lines.mockResolvedValue({ total: 1, lines: [line()] });
    renderPage();
    expect(await screen.findByText('WO-0001')).toBeTruthy();
    expect(screen.getByText('Partly received')).toBeTruthy();
    expect(api.lines).toHaveBeenCalledWith('token', expect.objectContaining({ open_only: true, ignored: false, offset: 0 }));
  });

  it('saves only the corrected fields of a line', async () => {
    api.lines.mockResolvedValue({ total: 1, lines: [line()] });
    api.correct.mockResolvedValue(line({ budget_dept: 'Team B', corrected: ['budget_dept'] }));
    renderPage();
    fireEvent.click(await screen.findByText('WO-0001'));
    fireEvent.change(screen.getByLabelText('Budget team'), { target: { value: 'Team B' } });
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(api.correct).toHaveBeenCalledWith('token', 'WO-0001', { budget_dept: 'Team B' }));
    expect(notify).toHaveBeenCalledWith('Corrections of WO-0001 saved.');
    expect(await screen.findByText('EMS: Team A')).toBeTruthy();
  });

});

describe('PoLinesTab Excel', () => {
  it('imports corrections pasted from Excel, all or none, and reads the lines again', async () => {
    api.lines.mockResolvedValue({ total: 1, lines: [line()] });
    api.importCorrections.mockResolvedValue({ set: 1, cleared: 1, unchanged: 0 });
    renderPage();
    await screen.findByText('WO-0001');
    fireEvent.click(screen.getByRole('button', { name: /Spreadsheet/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Import/ }));
    fireEvent.change(screen.getByLabelText('Pasted table'), { target: { value: 'WO No\tBudget team\nWO-0001\tTeam B\nWO-0002\t' } });
    fireEvent.click(screen.getByText('Check rows'));
    fireEvent.click(screen.getByRole('button', { name: 'Import 2 correction(s)' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('1 correction(s) saved, 1 given back to EMS, 0 unchanged.'));
    expect(api.importCorrections).toHaveBeenCalledWith('token', [
      { wo_no: 'WO-0001', field: 'budget_dept', value: 'Team B' },
      { wo_no: 'WO-0002', field: 'budget_dept', value: '' },
    ]);
    await waitFor(() => expect(api.lines).toHaveBeenCalledTimes(2));
  });

  it('shows the rows the server refused on their sheet row', async () => {
    const { ApiError } = await import('../../services/procurementApi');
    api.lines.mockResolvedValue({ total: 1, lines: [line()] });
    api.importCorrections.mockRejectedValue(new ApiError(422, 'CORRECTIONS_INVALID', '1 row(s) cannot be applied: nothing was saved.', false,
      { errors: [{ row: 2, wo_no: 'WO-9999', field: 'budget_dept', message: 'No line WO-9999' }] }));
    renderPage();
    await screen.findByText('WO-0001');
    fireEvent.click(screen.getByRole('button', { name: /Spreadsheet/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Import/ }));
    fireEvent.change(screen.getByLabelText('Pasted table'), { target: { value: 'WO No\tBudget team\nWO-0001\tTeam B\nWO-9999\tTeam C' } });
    fireEvent.click(screen.getByText('Check rows'));
    fireEvent.click(screen.getByRole('button', { name: 'Import 2 correction(s)' }));
    expect(await screen.findByText('No stored line with this WO No: load its month first.')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('exports every page of the filtered lines', async () => {
    const many = Array.from({ length: 500 }, (_, i) => line({ wo_no: `WO-${i}` }));
    api.lines.mockResolvedValueOnce({ total: 501, lines: [line()] })
      .mockResolvedValueOnce({ total: 501, lines: many })
      .mockResolvedValueOnce({ total: 501, lines: [line({ wo_no: 'WO-LAST' })] });
    renderPage();
    await screen.findByText('WO-0001');
    fireEvent.click(screen.getByRole('button', { name: /Spreadsheet/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Export/ }));
    await waitFor(() => expect(download).toHaveBeenCalled());
    expect(api.lines).toHaveBeenLastCalledWith('token', expect.objectContaining({ limit: 500, offset: 500 }));
    const rows = download.mock.calls[0][1] as unknown[][];
    expect(rows).toHaveLength(502);
    expect(rows[501][0]).toBe('WO-LAST');
  });

});

describe('PoLinesTab rights', () => {
  it('gives no Import button to a role that cannot correct', async () => {
    perms.correctEmsPo = false;
    api.lines.mockResolvedValue({ total: 1, lines: [line()] });
    renderPage();
    await screen.findByText('WO-0001');
    fireEvent.click(screen.getByRole('button', { name: /Spreadsheet/ }));
    expect(screen.getByRole('menuitem', { name: /Export/ })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Import/ })).toBeNull();
  });
});
