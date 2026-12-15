import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { translator } from '../../../i18n/translate';
import type { EmNoRecord } from '../../../types/equipment';
import type { TeamConfig } from '../../../types/personnel';
import type { MasterError } from '../../../services/masterApi';
import { indexEmNos } from '../../../utils/masterData';
import { EmNoDrawer, newEmNoDraft } from './EmNoDrawer';

const team = (id: string, budgetCode: string): TeamConfig => ({
  id, name: `Team ${id}`, code: id, leadName: '', leadEmployeeId: '', assignedProcesses: [], assignedLines: [], location: '', active: true,
  budgetCode, budgetName: `Budget ${budgetCode}`,
});
const stored: EmNoRecord = {
  id: 'HWBMTL21EC0101', emNo: 'HWBMTL21EC0101', factory: 'HW', shop: 'B', groupLine: 'MTL', floor: '2', line: '#201', modelProduct: '',
  process: 'PA', machine: 'CLEAN', unit: '', assembly: '', element: '', team: 'T1', budgetCode: '62999', budgetName: 'Other budget',
};
const saveBatch = vi.fn<(kind: string, upserts: Record<string, unknown>[], deletes: string[]) => Promise<MasterError[]>>();
const master = {
  processes: [{ code: 'PA', name: 'Process A', sortOrder: 1, active: true }, { code: 'PE', name: 'Process E', sortOrder: 5, active: true }],
  lines: [{ id: '#201', factoryId: 'HW', processes: ['PA'], active: true }],
  teams: [team('T1', '62700'), team('T2', '62800')],
  emNos: [stored],
};
const value = { master, lines: master.lines, processes: master.processes, emIndex: indexEmNos(master.emNos), saveBatch };

vi.mock('../../../context/MasterDataContext', () => ({ useMasterData: () => value }));
vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ t: translator('en') }) }));
vi.mock('../../common/Toast', () => ({ useToast: () => vi.fn() }));

const open = (initial: Partial<EmNoRecord> & { id?: string }, canEditBudget = false) =>
  render(<EmNoDrawer initial={{ ...newEmNoDraft(), ...initial }} canEdit canEditBudget={canEditBudget} onClose={vi.fn()} />);
const sent = () => saveBatch.mock.calls[0][1][0];

describe('EmNoDrawer', () => {
  afterEach(() => {
    cleanup();
    saveBatch.mockReset();
  });

  it('shows what the server reads from the code and needs a team', async () => {
    saveBatch.mockResolvedValue([]);
    open({});
    fireEvent.change(screen.getByLabelText('EM No (14 chars) *'), { target: { value: 'hwbmtl21ec0199' } });
    expect(screen.getByText('Factory HW · shop B · group line MTL · floor 2 · line #201')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Machine *'), { target: { value: 'clean' } });
    expect(screen.getByText('Team is required')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Team *'), { target: { value: 'T2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveBatch).toHaveBeenCalled());
    // The process follows the line; the Budget Team is left to the server (the team's).
    expect(sent()).toMatchObject({ em_no: 'HWBMTL21EC0199', process: 'PA', machine: 'CLEAN', team: 'T2', budget_code: null, budget_name: null });
    expect(sent()).not.toHaveProperty('line');
  });

  it('refuses a code outside the layout', () => {
    open({});
    fireEvent.change(screen.getByLabelText('EM No (14 chars) *'), { target: { value: 'HWBMTL20EC0101' } });
    expect(screen.getByText('Character 8 of the EM No is the line number in hex (1-9, A-F)')).toBeTruthy();
  });

  it('shows server problems by their code, the server text for a code it does not know', async () => {
    saveBatch.mockResolvedValue([
      { key: 'HWBMTL21EC0101', field: 'team', code: 'OUT_OF_SCOPE', message: 'Team T1 is outside your scope.' },
      { key: 'HWBMTL21EC0101', field: null, code: 'SOMETHING_NEW', message: 'Server text' },
    ]);
    open(stored);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This team or EM No is outside your scope')).toBeTruthy();
    expect(screen.getByText('Server text')).toBeTruthy();
  });

  it('lets only ADMIN change the Budget Team, warns when it is not the team\'s and lets anyone go back to it', async () => {
    saveBatch.mockResolvedValue([]);
    open(stored);
    expect((screen.getByLabelText('Budget Team code') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('Not the Budget Team of the team (62700)');
    fireEvent.click(screen.getByRole('button', { name: "Use the team's" }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveBatch).toHaveBeenCalled());
    expect(sent()).toMatchObject({ budget_code: '', budget_name: '' });
  });

  it('sends an ADMIN\'s Budget Team, and leaves an untouched one out', async () => {
    saveBatch.mockResolvedValue([]);
    open(stored);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveBatch).toHaveBeenCalled());
    expect(sent()).toMatchObject({ budget_code: null, budget_name: null });
    cleanup();
    saveBatch.mockClear();
    open(stored, true);
    fireEvent.change(screen.getByLabelText('Budget Team code'), { target: { value: '62800' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveBatch).toHaveBeenCalled());
    expect(sent()).toMatchObject({ budget_code: '62800', budget_name: 'Other budget' });
  });
});
