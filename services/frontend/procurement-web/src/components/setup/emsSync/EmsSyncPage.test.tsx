import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { EmsSyncOverview } from '../../../services/emsPoApi';

const getToken = () => 'token';
const api = vi.hoisted(() => ({ overview: vi.fn(), start: vi.fn(), stop: vi.fn(), saveSettings: vi.fn() }));

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t, toggleLanguage: () => undefined }) };
});
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
vi.mock('../../common/Confirm', () => ({ useConfirm: () => async () => true }));
vi.mock('../../../services/emsPoApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/emsPoApi')>()),
  emsPoApi: api,
}));

import { EmsSyncPage } from './EmsSyncPage';

const idle = {
  running: false, trigger: '', run_id: null, blocks_total: 0, blocks_done: 0, blocks_failed: 0, current: '',
  started_at: null, finished_at: null, last_error: '', lines_new: 0, lines_changed: 0, lines_closed: 0,
};
const thisMonth = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
})();

const overview = (over: Partial<EmsSyncOverview> = {}): EmsSyncOverview => ({
  status: idle,
  config: {
    version: null,
    updated_by: '',
    settings: { enabled: false, weekdays: [1, 2, 3, 4, 5], times: ['07:30', '13:30'], reload_months: 12, first_month: thisMonth, interval_seconds: 3, max_consecutive_errors: 3, query_days: 10 },
  },
  blocks: [{ source: 'po', month: thisMonth, ok: true, rows: 40, open_lines: 7, error: '', seconds: 90, loaded_at: '2026-12-15T01:00:00Z' }],
  runs: [],
  ...over,
});

describe('EmsSyncPage', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the month grid and counts the blocks still missing', async () => {
    api.overview.mockResolvedValue(overview());
    api.start.mockResolvedValue({ ...idle, running: true, blocks_total: 2 });
    render(<EmsSyncPage />);
    // The current PO month holds 7 open lines; emergency and issue are not loaded: 2 blocks missing.
    expect(await screen.findByRole('button', { name: '7' })).toBeTruthy();
    expect(screen.getByText('No run yet: start one above.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Load missing months/ }));
    await waitFor(() => expect(api.start).toHaveBeenCalledWith('token', 'backfill', []));
  });

  it('starts a scheduled run by hand and reloads picked months', async () => {
    api.overview.mockResolvedValue(overview());
    api.start.mockResolvedValue({ ...idle, running: true, blocks_total: 1 });
    render(<EmsSyncPage />);
    fireEvent.click(await screen.findByRole('button', { name: '7' }));
    fireEvent.click(screen.getByRole('button', { name: /Load again/ }));
    await waitFor(() => expect(api.start).toHaveBeenCalledWith('token', 'months', [{ source: 'po', month: thisMonth }]));
    expect(await screen.findByRole('button', { name: /Stop/ })).toBeTruthy();
  });

  it('tells an SSO stop apart from other errors', async () => {
    api.overview.mockResolvedValue(overview({
      status: { ...idle, finished_at: '2026-12-15T02:00:00Z', last_error: 'EMS needs the SSO login of the PC (SSO_EXPIRED): sign in' },
    }));
    render(<EmsSyncPage />);
    expect(await screen.findByText('EMS needs the SSO sign-in of this PC: sign in, then run again.')).toBeTruthy();
  });

  it('shows why nothing loads when the server refuses', async () => {
    api.overview.mockRejectedValue(new Error('boom'));
    render(<EmsSyncPage />);
    expect(await screen.findByText('The server refused (ERROR): Error: boom')).toBeTruthy();
  });
});
