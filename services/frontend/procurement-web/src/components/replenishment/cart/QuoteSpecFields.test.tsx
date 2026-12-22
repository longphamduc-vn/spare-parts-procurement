import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QuoteSpecFields } from './QuoteSpecFields';
import type { PurchasePrepItem } from '../../../types/replenishment';
import type { RequisitionItem } from '../../../types/requisition';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
const getToken = () => 'token';
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
const emNoList = [{ id: 'e1', emNo: 'HWBMTL21EC0101', factory: 'HW', shop: 'B', groupLine: 'MTL', floor: '2', line: '#201', process: 'PA', machine: 'CLEAN', unit: '', assembly: '', maker: 'MAKER-01', team: 'T1' }];
const procurement = { emNoList, requisitions: [] as RequisitionItem[] };
vi.mock('../../../context/ProcurementContext', () => ({ useProcurement: () => procurement }));
vi.mock('../../../data/dataMode', () => ({ isSsoDataMode: () => true }));
vi.mock('../../../data/nexacroItems', () => ({ lookupQCode: () => ({ description: 'Roller ** NV-01', maker: 'MAKER-03', model: 'NV-01' }) }));
const quoteDescription = vi.fn();
vi.mock('../../../services/assistantApi', async (orig) => ({
  ...(await orig<typeof import('../../../services/assistantApi')>()),
  assistantApi: { quoteDescription: (...args: unknown[]) => quoteDescription(...args) },
}));

let n = 0;
const line = (o: Partial<PurchasePrepItem> = {}) =>
  ({ id: `l${++n}`, itemCode: 'QC-S0001', team: 'T1', quantity: 1, source: 'MANUAL', addedBy: 'E1', addedAt: '', purpose: 'QUOTE_ONLY', emNo: 'HWBMTL21EC0101', ...o }) as PurchasePrepItem;
const none = () => [];

describe('QuoteSpecFields', () => {
  beforeEach(() => {
    quoteDescription.mockReset();
    procurement.requisitions = [];
  });
  afterEach(cleanup);

  it('asks the assistant once for an empty description and marks a draft to check', async () => {
    quoteDescription.mockResolvedValueOnce({ text: 'Tên hàng tiếng Việt: Con lăn', found: false, links: [] });
    const onChange = vi.fn();
    render(<QuoteSpecFields idPrefix="x" line={line({ machineName: 'CLEAN' })} onChange={onChange} issuesOf={none} />);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ quoteSpec: { viDescription: 'Tên hàng tiếng Việt: Con lăn', viSource: 'DRAFT', viLinks: undefined } }));
    expect(quoteDescription).toHaveBeenCalledWith('token', expect.objectContaining({ item_code: 'QC-S0001', model: 'NV-01', machine: 'CLEAN' }));
  });

  it('takes the text an earlier quote request of the code had instead of asking', () => {
    procurement.requisitions = [{ code: 'R1', itemCode: 'QC-S0001', createdAt: '2026-12-01', quoteSpec: { viDescription: 'Gương' } } as RequisitionItem];
    const onChange = vi.fn();
    render(<QuoteSpecFields idPrefix="x" line={line()} onChange={onChange} issuesOf={none} />);
    expect(onChange).toHaveBeenCalledWith({ quoteSpec: { viDescription: 'Gương', viSource: undefined, viLinks: undefined } });
    expect(quoteDescription).not.toHaveBeenCalled();
  });

  it('shows the EM No maker and location and records the chemical choice', () => {
    const onChange = vi.fn();
    const filled = line({ quoteSpec: { viDescription: 'x', viSource: 'FOUND', viLinks: ['https://example.com/a'] } });
    render(<QuoteSpecFields idPrefix="x" line={filled} onChange={onChange} issuesOf={none} />);
    expect(screen.getByText('From the EM No: MAKER-01')).toBeTruthy();
    expect(screen.getByText('From the EM No: HW, 2F, #201')).toBeTruthy();
    expect(screen.getByRole('link', { name: '[1]' }).getAttribute('href')).toBe('https://example.com/a');
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(onChange).toHaveBeenCalledWith({ quoteSpec: { ...filled.quoteSpec, chemical: 'Y' } });
  });
});
