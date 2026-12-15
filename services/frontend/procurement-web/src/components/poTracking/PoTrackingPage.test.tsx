import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { EmsPoLine } from '../../services/emsPoApi';

const getToken = () => 'token';
const api = vi.hoisted(() => ({ lines: vi.fn(), correct: vi.fn(), ignore: vi.fn() }));
const perms = vi.hoisted(() => ({ readEmsPo: true, correctEmsPo: true, ignoreEmsPo: true }));
const notify = vi.fn();

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t, toggleLanguage: () => undefined }) };
});
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
vi.mock('../../hooks/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('../common/Toast', () => ({ useToast: () => notify }));
vi.mock('../../services/emsPoApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/emsPoApi')>()),
  emsPoApi: api,
}));

import { PoTrackingPage } from './PoTrackingPage';

const EMS = { budget_dept: 'Team A', budget_dept_code: 'TA', em_no: 'EM-1', requestor_name: 'Requestor 1', requestor_dept: 'Dept 1' };
const line = (over: Partial<EmsPoLine> = {}): EmsPoLine => ({
  wo_no: 'WO-0001', is_emergency: false, block_month: '2026-01', prv_no: 'PRV-1', po_request_no: 'PR-1', po_no: 'PO-1',
  item: 'Q0000001', item_desc: 'Bearing', request_qty: 4, po_qty: 4, receiving_qty: 1, issue_qty: null, po_cancel: false,
  prv_status: 'APPROVED', request_date: '2026-01-05', po_date: '2026-01-08', receiving_date: '', delivery_confirm_date: '2026-02-01',
  vendor_name: 'Vendor 1', ...EMS, status: 'PARTLY_RECEIVED', is_open: true, labels: [], unit_price: 12.5, price_source: 'PO',
  price_provisional: true, ignored: false, ignore_note: '', ignored_by: '', corrected: [], ems_changed: [], ems_values: EMS,
  synced_at: '2026-12-15T01:00:00Z', ...over,
});

const renderPage = () => render(
  <MemoryRouter initialEntries={['/po-tracking']}>
    <Routes>
      <Route path="/po-tracking" element={<PoTrackingPage />} />
      <Route path="/" element={<p>Start page</p>} />
    </Routes>
  </MemoryRouter>,
);

describe('PoTrackingPage', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    perms.readEmsPo = true;
  });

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

  it('sends a role without the right back to the start page', () => {
    perms.readEmsPo = false;
    renderPage();
    expect(screen.getByText('Start page')).toBeTruthy();
    expect(api.lines).not.toHaveBeenCalled();
  });
});
