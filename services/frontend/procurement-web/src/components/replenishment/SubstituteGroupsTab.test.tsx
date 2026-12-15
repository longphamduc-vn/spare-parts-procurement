import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { translator } from '../../i18n/translate';
import type { SubstituteGroup } from '../../types/replenishment';
import { SubstituteGroupsTab } from './SubstituteGroupsTab';

const t = translator('en');
const saveGroups = vi.fn();
const notify = vi.fn();
let groups: SubstituteGroup[] = [];

vi.mock('../../context/LanguageContext', () => ({ useLanguage: () => ({ t, language: 'en' }) }));
vi.mock('../../context/ProcurementContext', () => ({ useProcurement: () => ({ currentUser: { employeeId: 'E1' } }) }));
vi.mock('../../hooks/usePermissions', () => ({ usePermissions: () => ({ editSubstituteGroups: true }) }));
vi.mock('../common/Toast', () => ({ useToast: () => notify }));
vi.mock('../../hooks/useDownloadTable', () => ({ useDownloadTable: () => vi.fn() }));
vi.mock('./SubstituteImportModal', () => ({ SubstituteImportModal: () => <div>Substitute import dialog</div> }));
vi.mock('../../context/ReplenishmentContext', () => ({
  newId: (p: string) => `${p}-1`,
  useReplenishment: () => ({ groups, saveGroups, removeGroup: vi.fn(), saveGroup: vi.fn(), customNames: {} }),
}));
vi.mock('../../utils/substitutes', async (orig) => ({
  ...(await orig<typeof import('../../utils/substitutes')>()),
  proposeGroupsFromEms: () => [{ codes: ['Q1', 'Q2'], primaryCode: 'Q1', direction: 'TWO_WAY', reason: 'CI' }],
}));

describe('SubstituteGroupsTab', () => {
  beforeEach(() => {
    groups = [];
    vi.clearAllMocks();
  });
  afterEach(cleanup);

  it('offers Export, Template and Import in that order; Import opens the import dialog', () => {
    render(<SubstituteGroupsTab />);
    expect((screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement).disabled).toBe(true);
    const names = screen.getAllByRole('button').map((b) => b.textContent?.trim());
    expect(names.slice(0, 4)).toEqual(['Export', 'Template', 'Import', 'New group']);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(screen.getByText('Substitute import dialog')).toBeTruthy();
  });

  it('shows the EMS proposals in the user language and creates them all', () => {
    render(<SubstituteGroupsTab />);
    expect(screen.getByText('Groups suggested from EMS mappings (CI / EOL / duplicate): 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Review' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create all' }));
    expect(saveGroups).toHaveBeenCalledWith([expect.objectContaining({ primaryCode: 'Q1', codes: ['Q1', 'Q2'] })]);
    expect(notify).toHaveBeenCalledWith('Created 1 groups from EMS');
  });
});
