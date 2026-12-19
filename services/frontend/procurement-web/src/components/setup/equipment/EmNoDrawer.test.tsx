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
  id: 'HWBMTL21EC0101', emNo: 'HWBMTL21EC0101', factory: 'HW', shop: 'B', groupLine: 'MTL', floor: '2', line: '#201',
  process: 'PA', machine: 'CLEAN', unit: '', assembly: '', element: '', team: 'T1',
};
const saveBatch = vi.fn<(kind: string, upserts: Record<string, unknown>[], deletes: string[]) => Promise<MasterError[]>>();
const master = {
  processes: [{ code: 'PA', name: 'Process A', active: true }, { code: 'PE', name: 'Process E', active: true }],
  lines: [{ id: '#201', factoryId: 'HW', processes: ['PA'], active: true }],
  teams: [team('T1', '62700'), team('T2', '62800')],
  emNos: [stored],
};
const value = { master, lines: master.lines, processes: master.processes, emIndex: indexEmNos(master.emNos), saveBatch };

vi.mock('../../../context/MasterDataContext', () => ({ useMasterData: () => value }));
vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ t: translator('en') }) }));
vi.mock('../../common/Toast', () => ({ useToast: () => vi.fn() }));

const open = (initial: Partial<EmNoRecord> & { id?: string }) =>
  render(<EmNoDrawer initial={{ ...newEmNoDraft(), ...initial }} canEdit onClose={vi.fn()} />);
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
    fireEvent.change(screen.getByLabelText('Process *'), { target: { value: 'PA' } });
    fireEvent.change(screen.getByLabelText('Team *'), { target: { value: 'T2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveBatch).toHaveBeenCalled());
    // The parts read from the code are left to the server.
    expect(sent()).toMatchObject({ em_no: 'HWBMTL21EC0199', process_code: 'PA', machine: 'CLEAN', team_code: 'T2' });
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
});
