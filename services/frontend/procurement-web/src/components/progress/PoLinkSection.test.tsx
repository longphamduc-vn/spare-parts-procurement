import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { RequisitionPo } from '../../services/emsPoApi';
import { poLine } from '../../test/poLine';
import type { RequisitionItem } from '../../types/requisition';

const updateRequisition = vi.fn();
const notify = vi.fn();
const perms = vi.hoisted(() => ({ ignoreEmsPo: true }));

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
vi.mock('../../context/ProcurementContext', () => ({ useProcurement: () => ({ updateRequisition }) }));
vi.mock('../../hooks/usePermissions', () => ({ usePermissions: () => perms }));
vi.mock('../common/Toast', () => ({ useToast: () => notify }));

import { EmsStatusSection } from './PoLinkSection';

const req = { id: 'r1', code: 'REQ-2026-001', itemCode: 'Q0000001', quantity: 2, unit: 'EA', status: 'APPROVED' } as RequisitionItem;
const po = (over: Partial<RequisitionPo>): RequisitionPo =>
  ({ requisition_id: 'r1', line: null, allocated_qty: null, shared_with: 0, suggestions: [], ...over });
const show = (data: RequisitionPo | null, onLinked = vi.fn()) =>
  render(<EmsStatusSection req={req} ems={{ loading: false, data }} onRefresh={vi.fn()} onLinked={onLinked} />);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  perms.ignoreEmsPo = true;
});

describe('EmsStatusSection', () => {
  it('shows the linked line, the share received for this requisition and a shared PO', () => {
    show(po({ line: poLine({ receiving_qty: 3, receiving_date: '2026-01-20' }), allocated_qty: 1, shared_with: 2 }));
    expect(screen.getByText('Partly received')).toBeTruthy();
    expect(screen.getByText('1 / 2 EA · 2026-01-20')).toBeTruthy();
    expect(screen.getByText('12.5 (PO price, provisional)')).toBeTruthy();
    expect(screen.getByText(/PO PO-1 \(3\) is shared by 2 requisitions/)).toBeTruthy();
  });

  it('lets LEC link a suggested line', () => {
    const onLinked = vi.fn();
    const line = poLine({ wo_no: 'WO-0002', prv_no: 'PRV-2' });
    show(po({ suggestions: [line] }), onLinked);
    fireEvent.click(screen.getByRole('button', { name: /Link/ }));
    expect(updateRequisition).toHaveBeenCalledWith('r1', { emsWoNo: 'WO-0002', emsPrvNo: 'PRV-2' });
    expect(onLinked).toHaveBeenCalledWith(line);
    expect(notify).toHaveBeenCalledWith('Linked REQ-2026-001 to WO-0002.');
  });

  it('shows suggestions without the Link button to other roles, and says when nothing is found', () => {
    perms.ignoreEmsPo = false;
    show(po({ suggestions: [poLine()] }));
    expect(screen.getByText('WO-0001')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Link/ })).toBeNull();
    cleanup();
    show(null);
    expect(screen.getByText(/No EMS PO line is linked/)).toBeTruthy();
  });

  it('shows a read error in words, with the refresh named as everywhere', () => {
    render(<EmsStatusSection req={req} ems={{ loading: false, error: 'SIGNED_OUT' }} onRefresh={vi.fn()} onLinked={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Refresh from EMS' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Sign in to procurement-api first.');
  });
});
