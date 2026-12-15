import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ProgressToolbar } from './ProgressToolbar';
import { EmsStatusSection } from './ProgressDrawerSections';
import { SourcingBlock } from './SourcingBlock';
import type { ProgressFilters } from './useProgressFilters';
import type { RequisitionItem } from '../../types/requisition';

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});
vi.mock('../../context/ProcurementContext', () => ({
  useProcurement: () => ({ demandReasons: [], teamsList: [], policySettings: { emsSimulationUrl: 'http://ems.test' }, updateRequisition: vi.fn() }),
  useProcurementData: () => ({ currentUser: { employeeId: 'E1', name: 'Lec', teamLabel: 'Team 2' }, personnelList: [] }),
}));
vi.mock('../../hooks/usePermissions', () => ({ usePermissions: () => ({ editDelivery: true }) }));
vi.mock('../common/Toast', () => ({ useToast: () => vi.fn() }));
vi.mock('../../data/nexacroItems', () => ({
  lookupQCode: () => ({ item_code: 'QA', interlock_stop_po: false, unit_price_sp: 0 }),
}));

const filters = {
  filter: { query: '', state: 'OPEN', reason: 'ALL', team: 'ALL', risk: 'ALL', overdueOnly: false, onlyMine: false },
  setFilter: vi.fn(),
  hasCustomFilters: false,
} as unknown as ProgressFilters;

const req = (o: Partial<RequisitionItem>): RequisitionItem =>
  ({ id: 'r1', code: 'REQ-2026-001', itemCode: 'QA', quantity: 1, unit: 'EA', status: 'IN_REVIEW', ...o }) as RequisitionItem;

describe('EMS refresh buttons on Progress', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('names the toolbar re-read "Refresh from EMS" with the row count', () => {
    const onRefresh = vi.fn();
    render(<ProgressToolbar filters={filters} fetchable={3} refreshing={false} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh from EMS (3)' }));
    expect(onRefresh).toHaveBeenCalled();
  });

  it('gives the EMS status refresh a translated name and shows a translated read error', () => {
    render(<EmsStatusSection req={req({})} ems={{ loading: false, error: 'timeout' }} onRefresh={vi.fn()} isOwner={false} />);
    expect(screen.getByRole('button', { name: 'Refresh from EMS' }).title).toBe('Refresh from EMS');
    expect(screen.getByRole('alert').textContent).toBe('Could not read EMS: timeout. Check that EMS (http://ems.test) is reachable.');
  });

  it('applies the EMS answer to the requisition with "Use EMS answer"', () => {
    const run = vi.fn();
    render(<SourcingBlock req={req({ activeCode: { status: 'REQUESTED' } } as Partial<RequisitionItem>)} actions={['ACTIVE_CODE']} lecName="LEC" run={run} />);
    const button = screen.getByRole('button', { name: 'Use EMS answer' }) as HTMLButtonElement;
    expect(button.title).toBe('EMS has the answer: apply it to the requisition');
    fireEvent.click(button);
    expect(run).toHaveBeenCalledWith('ACTIVE_CODE', expect.objectContaining({ activeStatus: 'ACTIVE' }), expect.any(String));
  });
});
