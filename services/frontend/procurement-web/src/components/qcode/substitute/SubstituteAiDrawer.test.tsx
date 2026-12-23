import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const getToken = () => 'token';
const api = vi.hoisted(() => ({ substituteModels: vi.fn() }));
const excel = vi.hoisted(() => ({ download: vi.fn() }));
const notify = vi.fn();

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));
vi.mock('../../../services/assistantApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/assistantApi')>()),
  assistantApi: api,
}));
vi.mock('./substituteExcel', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./substituteExcel')>()),
  downloadSubstituteExcel: excel.download,
}));

import { ApiError } from '../../../services/procurementApi';
import { SubstituteAiDrawer } from './SubstituteAiDrawer';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const parts = [
  { item_code: 'QC-S0001', description: 'Conveyor Roller', maker: 'MAKER-01', model: 'NV-01' },
  { item_code: 'QC-S0002', description: 'Coolant', maker: '', model: '' },
];
const found = { item: 'QC-S0100', description: 'Roller NV-02', maker: 'MAKER-01', model: 'NV-02' };

describe('SubstituteAiDrawer', () => {
  it('asks for each code in turn, shows EMS codes and exports the picked models without a code', async () => {
    api.substituteModels
      .mockResolvedValueOnce({
        item_code: 'QC-S0001',
        sourced: true,
        description_only: false,
        links: ['https://example.com/nv'],
        candidates: [
          { maker: 'MAKER-01', model: 'NV-02', kind: 'successor', confidence: 'high', reason: 'Newer', codes: [found], search_error: '' },
          { maker: 'OTHER', model: 'RX-9', kind: 'equivalent', confidence: 'low', reason: 'Same size', codes: [], search_error: '' },
        ],
      })
      .mockRejectedValueOnce(new ApiError(503, 'LLM_UNAVAILABLE', 'down'));
    excel.download.mockResolvedValueOnce(undefined);
    const onShowCodes = vi.fn();
    render(<SubstituteAiDrawer parts={parts} onClose={vi.fn()} onShowCodes={onShowCodes} />);

    await waitFor(() => expect(screen.getByText('The assistant service cannot be reached. Try again later.')).toBeTruthy());
    expect(api.substituteModels).toHaveBeenNthCalledWith(1, 'token', parts[0], expect.any(AbortSignal));
    expect(screen.getByText('No model: suggested from the description only')).toBeTruthy();
    expect(screen.getByText('AI sure: high')).toBeTruthy();
    expect(screen.getByText('2 model(s) · 1 in EMS · 1 without a code')).toBeTruthy();
    expect(screen.getByText('2/2 codes done')).toBeTruthy();
    expect(screen.getByText('1 failed')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'AI search progress' }).getAttribute('aria-valuenow')).toBe('2');
    expect(screen.getByText('Failed')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Show in results' }));
    expect(onShowCodes).toHaveBeenCalledWith(['QC-S0100']);

    expect(screen.getByText('1 model(s) without a code picked')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Export Excel/ }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('1 model(s) exported'));
    const rows = excel.download.mock.calls[0][1];
    expect(rows.map((r: { candidate: { model: string } }) => r.candidate.model)).toEqual(['RX-9']);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Export to register' }));
    expect((screen.getByRole('button', { name: /Export Excel/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
