import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QuoteOnlySection } from './QuoteOnlySection';
import type { RequisitionItem } from '../../types/requisition';

const updateStatus = vi.fn(() => null);
const setActiveView = vi.fn();
const addToCart = vi.fn();
const notify = vi.fn();

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
vi.mock('../../context/ProcurementContext', () => ({ useProcurement: () => ({ updateStatus, setActiveView }) }));
vi.mock('../../context/ReplenishmentContext', () => ({ useReplenishment: () => ({ cart: [], addToCart }) }));
vi.mock('../../hooks/usePermissions', () => ({ usePermissions: () => ({ reviewRequisitions: true, registerPurchases: true }) }));
vi.mock('../common/Toast', () => ({ useToast: () => notify }));

const req = (o: Partial<RequisitionItem>): RequisitionItem =>
  ({ id: 'r1', code: 'REQ-2026-001', itemCode: 'QA', quantity: 10, unit: 'EA', estimatedPrice: 20, purpose: 'QUOTE_ONLY', status: 'APPROVED', team: 'T1', ...o }) as RequisitionItem;

describe('QuoteOnlySection', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('keeps "Close as quoted" disabled, with the reason, until the price is received', () => {
    render(<QuoteOnlySection req={req({ quote: { status: 'REQUESTED' } })} />);
    const button = screen.getByText('Close as quoted') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toBe('The price is not received yet.');
  });

  it('closes as quoted once the price is in', () => {
    render(<QuoteOnlySection req={req({ quote: { status: 'RECEIVED', unitPrice: 12 } })} />);
    fireEvent.click(screen.getByText('Close as quoted'));
    expect(updateStatus).toHaveBeenCalledWith('r1', 'QUOTED');
  });

  it('lets LEC close a submitted one without waiting for the review', () => {
    render(<QuoteOnlySection req={req({ status: 'SUBMITTED', quote: { status: 'RECEIVED', unitPrice: 12 } })} />);
    fireEvent.click(screen.getByText('Close as quoted'));
    expect(updateStatus).toHaveBeenCalledWith('r1', 'QUOTED');
  });

  it('offers no close on a draft', () => {
    render(<QuoteOnlySection req={req({ status: 'DRAFT', quote: { status: 'RECEIVED', unitPrice: 12 } })} />);
    expect(screen.queryByText('Close as quoted')).toBeNull();
  });

  it('turns a quoted requisition into a purchase-prep line linked to it', () => {
    render(<QuoteOnlySection req={req({ status: 'QUOTED', quotedUnitPrice: 12 })} />);
    fireEvent.click(screen.getByText('Create purchase requisition'));
    expect(addToCart).toHaveBeenCalledWith([expect.objectContaining({ itemCode: 'QA', fields: expect.objectContaining({ fromQuoteRequisitionId: 'REQ-2026-001' }) })]);
    expect(setActiveView).toHaveBeenCalledWith('purchase-prep');
  });
});
