import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PersonnelSection } from './PersonnelSection';
import { ApiError } from '../../../services/procurementApi';
import { translator } from '../../../i18n/translate';
import type { PersonnelMember, TeamConfig } from '../../../types';

const team: TeamConfig = {
  id: 'T1', name: 'Team A', code: 'T1', leadName: '', leadEmployeeId: '', assignedProcesses: ['PE', 'PF'], assignedLines: [], location: '', active: true,
};
const person = (employeeId: string, processes: string[], process = processes[0] ?? ''): PersonnelMember => ({
  id: employeeId, employeeId, name: `Person ${employeeId}`, role: 'ENGINEER', title: 'Engineer', process, processes, team: 'Team A', isActive: true,
});
const PEOPLE = [person('EMP-S001', ['PE', 'PF'], 'PE'), { ...person('EMP-S002', ['PE']), part: 'P9' }, person('EMP-S003', [])];

const updatePersonnel = vi.fn();
const notify = vi.fn();
const downloadCsv = vi.fn();
vi.mock('../../../context/ProcurementContext', () => ({
  useProcurement: () => ({
    teamsList: [team], personnelList: PEOPLE, addPersonnel: vi.fn(), updatePersonnel, deletePersonnel: vi.fn(), importPersonnelFromExcel: vi.fn(),
  }),
}));
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({ activeProcessCodes: ['PE', 'PF'], parts: [{ code: 'P9', name: 'Wire', team: 'T1', processes: ['PE'], active: true }] }),
}));
vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ t: translator('en') }) }));
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));
vi.mock('../../../utils/csv', async (orig) => ({ ...(await orig<typeof import('../../../utils/csv')>()), downloadCsv: (...a: unknown[]) => downloadCsv(...a) }));
// The list view needs the whole app (sign-in, grid): a stub shows what the section passes to it.
vi.mock('./PersonnelTab', () => ({
  PersonnelTab: (p: {
    filteredPersonnel: PersonnelMember[]; setPersonnelProcessFilter: (v: string) => void; onOpenEdit: (m: PersonnelMember) => void; onExportCsv: () => void;
  }) => (
    <div>
      <button type="button" onClick={() => p.setPersonnelProcessFilter('PF')}>filter PF</button>
      <button type="button" onClick={() => p.onOpenEdit(PEOPLE[0])}>edit first</button>
      <button type="button" onClick={() => p.onOpenEdit(PEOPLE[1])}>edit second</button>
      <button type="button" onClick={p.onExportCsv}>export</button>
      <ul>{p.filteredPersonnel.map((m) => <li key={m.id}>{m.employeeId}</li>)}</ul>
    </div>
  ),
}));

describe('PersonnelSection', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('filters by any of a person\'s processes', () => {
    render(<PersonnelSection />);
    fireEvent.click(screen.getByText('filter PF'));
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['EMP-S001']);
  });

  it('exports the processes as one cell and the current process beside it', () => {
    render(<PersonnelSection />);
    fireEvent.click(screen.getByText('export'));
    const [, rows] = downloadCsv.mock.calls[0] as [string, string[][]];
    expect(rows[0].slice(4, 6)).toEqual(['Processes', 'Current process']);
    expect(rows[1].slice(4, 6)).toEqual(['PE, PF', 'PE']);
  });

  it("shows the person's part read only, offers only its processes and never saves the part", async () => {
    updatePersonnel.mockResolvedValueOnce(undefined);
    render(<PersonnelSection />);
    fireEvent.click(screen.getByText('edit second'));
    expect(screen.getByText('Wire')).toBeTruthy();
    expect(screen.getByText(/^Set in Users & roles/)).toBeTruthy();
    const group = screen.getByRole('group', { name: 'Processes' });
    expect(within(group).queryByRole('button', { name: 'PF' })).toBeNull();
    expect(within(group).getByRole('button', { name: 'PE' })).toBeTruthy();
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(updatePersonnel).toHaveBeenCalled());
    expect(updatePersonnel.mock.calls[0][1]).not.toHaveProperty('part');
  });

  it('saves the process list and shows a refused list as a warning, keeping the form open', async () => {
    updatePersonnel.mockRejectedValueOnce(new ApiError(422, 'PROCESSES_NOT_IN_PART', 'Not a process of part P1: PF.'));
    render(<PersonnelSection />);
    fireEvent.click(screen.getByText('edit first'));
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(notify).toHaveBeenCalled());
    expect(updatePersonnel).toHaveBeenCalledWith('EMP-S001', expect.objectContaining({ processes: ['PE', 'PF'], process: 'PE' }));
    expect(notify).toHaveBeenCalledWith(
      "Not saved: A process is not one of the person's part: Not a process of part P1: PF.",
      { tone: 'warning' },
    );
    expect(screen.getByText('Save')).toBeTruthy();
  });
});
