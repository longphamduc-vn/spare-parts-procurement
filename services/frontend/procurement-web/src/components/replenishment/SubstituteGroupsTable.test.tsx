import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { translator } from '../../i18n/translate';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import type { SubstituteGroup } from '../../types/replenishment';
import { SubstituteGroupsTable } from './SubstituteGroupsTable';

const t = translator('en');
vi.mock('../../context/LanguageContext', () => ({ useLanguage: () => ({ t, language: 'en' }) }));
vi.mock('../../data/dataMode', () => ({ isSsoDataMode: () => false }));

const ITEMS: Record<string, Partial<NexacroItemInfo>> = {
  'QC-S0001': { description: 'Vacuum pad 7mm', unit_price_sp: 12.5, unit_price_status_code: 'UP001', available_qty: 3, uom: 'EA' },
  'QC-S0002': { description: 'Vacuum pad 7mm (new)', unit_price_sp: 0, available_qty: 0, uom: 'EA', interlock_disuse: true },
};
vi.mock('../../data/nexacroItems', () => ({
  lookupQCode: (code: string) => (ITEMS[code] ? ({ item_code: code, ...ITEMS[code] } as NexacroItemInfo) : null),
}));

const group: SubstituteGroup = {
  id: 'g1', name: 'Vacuum pads (CI)', direction: 'ONE_WAY', primaryCode: 'QC-S0001',
  codes: ['QC-S0001', 'QC-S0002', 'QC-S0099'], createdBy: 'EMP-S001', updatedAt: '2026-12-01T00:00:00Z',
};

describe('SubstituteGroupsTable', () => {
  afterEach(cleanup);

  it('shows the group name and each member code with its price, stock and most severe interlock', () => {
    render(<SubstituteGroupsTable groups={[group]} customNames={{}} canEdit={false} onEdit={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText('Vacuum pads (CI) · Vacuum pad 7mm')).toBeTruthy();
    expect(screen.getByText('$12.50')).toBeTruthy();
    expect(screen.getByText('Stock 3 EA')).toBeTruthy();
    const replaced = screen.getByText('QC-S0002').parentElement!;
    expect(within(replaced).getByText('Stock 0 EA')).toBeTruthy();
    expect(within(replaced).getByText('Disuse')).toBeTruthy();
    expect(within(screen.getByText('QC-S0099').parentElement!).getByText('Not in catalog')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Edit/ })).toBeNull();
  });

  it('edits and deletes a group when the user may', () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(<SubstituteGroupsTable groups={[group]} customNames={{}} canEdit onEdit={onEdit} onDelete={onDelete} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit QC-S0001' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete QC-S0001' }));
    expect(onEdit).toHaveBeenCalledWith(group);
    expect(onDelete).toHaveBeenCalledWith(group);
  });
});
