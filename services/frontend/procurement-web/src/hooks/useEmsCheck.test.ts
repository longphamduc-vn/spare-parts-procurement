import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useEmsCheck } from './useEmsCheck';
import { itemsApi } from '../services/itemsApi';
import type { RequisitionItem } from '../types/requisition';
import type { SourcingContacts } from '../utils/sourcing';
import { translator } from '../i18n/translate';

const t = translator('en');

const reviewRequisition = vi.fn((): string | null => null);
let session: object | null = null;
vi.mock('../context/LanguageContext', () => ({ useLanguage: () => ({ t }) }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ session, getToken: () => 't' }) }));
vi.mock('../context/ProcurementContext', () => ({ useProcurement: () => ({ reviewRequisition }) }));
vi.mock('../data/nexacroItems', () => ({
  lookupQCode: () => ({ catalog_group: 'Pads', unit_price_sp: 0, unit_price_status_code: 'UP005' }),
}));

const contacts = {
  PURCHASER: [{ employeeId: 'E1', name: 'Buyer One', email: '', scope: ['Pads'], active: true, emsPersonId: 'B1' }],
} as unknown as SourcingContacts;
const req = { id: 'r1', code: 'REQ-1', itemCode: 'qa1', quote: { status: 'NEEDED' } } as unknown as RequisitionItem;

describe('useEmsCheck', () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    session = null;
  });

  it('without a session assigns the purchaser of the catalog group', async () => {
    const report = vi.fn();
    const { result } = renderHook(() => useEmsCheck(contacts, report));
    await act(() => result.current.checkEms([req], 'QUOTE'));
    expect(reviewRequisition).toHaveBeenCalledWith('r1', 'QUOTE', { quoteStep: 'ASSIGN', contact: 'Buyer One' });
    expect(report).toHaveBeenCalledWith('EMS: 1 purchaser(s) assigned, 1 RFQ status update(s)', []);
  });

  it('signed in, assigns only the buyer EMS shows for the company', async () => {
    session = { user: {} };
    const buyers = vi.spyOn(itemsApi, 'buyers').mockResolvedValue([{ item: 'QA1', buyer_id: 'B9', buyer_name: 'Other', po_ownership: '' }] as Awaited<ReturnType<typeof itemsApi.buyers>>);
    const report = vi.fn();
    const { result } = renderHook(() => useEmsCheck(contacts, report));
    await act(() => result.current.checkEms([req], 'QUOTE'));
    expect(buyers).toHaveBeenCalledWith('t', ['QA1']);
    expect(reviewRequisition).not.toHaveBeenCalledWith('r1', 'QUOTE', expect.objectContaining({ quoteStep: 'ASSIGN' }));
    expect(report.mock.calls[0][0]).toContain('not a Settings purchaser in EMS: QA1 → Other');
  });
});
