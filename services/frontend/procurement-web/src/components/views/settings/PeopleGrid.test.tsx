import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { PeopleGrid } from './PeopleGrid';
import { ApiError } from '../../../services/procurementApi';
import { translator } from '../../../i18n/translate';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import type { PersonnelMember } from '../../../types';

const bulk = vi.fn();
const reloadPersonnel = vi.fn(async () => undefined);
const getToken = () => 'token';
const PERSON: PersonnelMember = {
  id: 'EMP-S001', employeeId: 'EMP-S001', name: 'Nguyen Van A', role: 'TECHNICIAN', process: 'PE', processes: ['PE', 'PF'], team: 'Team A', isActive: true,
};
const IN_PART: PersonnelMember = { ...PERSON, id: 'EMP-S002', employeeId: 'EMP-S002', part: 'P1', processes: ['PF'], process: 'PF' };
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ t: translator('en') }) }));
vi.mock('../../common/Toast', () => ({ useToast: () => vi.fn() }));
vi.mock('../../../context/ProcurementContext', () => ({
  useProcurement: () => ({
    personnelList: [PERSON, IN_PART], personnelSource: 'server', reloadPersonnel, addPersonnel: vi.fn(), updatePersonnel: vi.fn(), deletePersonnel: vi.fn(),
    teamsList: [{ id: 'T1', name: 'Team A', assignedProcesses: ['PE', 'PF'] }],
  }),
}));
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({
    processes: ['PE', 'PF', 'WB'].map((code) => ({ code, name: code })),
    parts: [{ code: 'P1', name: 'Wire', team: 'T1', processes: ['PF'], active: true }],
  }),
}));
vi.mock('../../../services/procurementApi', async (orig) => {
  const real = await orig<typeof import('../../../services/procurementApi')>();
  return { ...real, personnelApi: { ...real.personnelApi, bulk: (...a: unknown[]) => bulk(...a), remove: vi.fn() } };
});

interface GridProps {
  columns: GridColumn<PersonnelMember>[];
  onSave: (c: GridChanges) => Promise<GridSaveError[]>;
}
let grid: GridProps;
vi.mock('../../grid/DataGrid', () => ({
  DataGrid: (props: GridProps) => {
    grid = props;
    return null;
  },
}));
const column = (key: string) => grid.columns.find((c) => c.key === key)!;
const draft = { employeeId: 'EMP-S001', name: 'Nguyen Van A', ssoId: '', role: 'ENGINEER', processes: ['PE', 'PF'], process: 'PF', team: 'Team A', isActive: true };

describe('PeopleGrid', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows every workflow role and the processes as a list', () => {
    render(<PeopleGrid canEdit />);
    expect(column('role').options?.map((o) => o.value)).toEqual(['ENGINEER', 'LEC', 'LEADER', 'TECHNICIAN']);
    expect(column('processes').type).toBe('multiselect');
    expect(column('processes').get(PERSON)).toEqual(['PE', 'PF']);
  });

  it("checks the processes against the team and the current one against the list", () => {
    render(<PeopleGrid canEdit />);
    expect(column('processes').validate?.(['PE', 'WB'], draft)).toBe('Not a process of the Team (PE, PF)');
    expect(column('processes').validate?.(['PE'], draft)).toBeNull();
    expect(column('process').validate?.('WB', draft)).toBe("The current process must be one of the person's processes.");
    expect(column('process').validate?.('', draft)).toBeNull();
  });

  it("checks a person placed in a part against the part's processes", () => {
    render(<PeopleGrid canEdit />);
    const inPart = { ...draft, employeeId: 'EMP-S002' };
    expect(column('processes').validate?.(['PE', 'PF'], inPart)).toBe('Not a process of part Wire (PF)');
    expect(column('processes').validate?.(['PF'], inPart)).toBeNull();
  });

  it('saves the process list and shows a refused one in words', async () => {
    render(<PeopleGrid canEdit />);
    bulk.mockResolvedValueOnce({ created: [], updated: [], skipped: [] });
    expect(await grid.onSave({ upserts: [{ draft, key: 'EMP-S001', isNew: false }], deletes: [] })).toEqual([]);
    expect(bulk).toHaveBeenCalledWith('token', [expect.objectContaining({ employee_no: 'EMP-S001', processes: ['PE', 'PF'], process: 'PF' })], true);

    bulk.mockRejectedValueOnce(new ApiError(422, 'PROCESS_NOT_IN_LIST', 'x'));
    expect(await grid.onSave({ upserts: [{ draft, key: 'EMP-S001', isNew: false }], deletes: [] })).toEqual([
      { key: '', field: null, message: "The current process must be one of the person's processes." },
    ]);
  });
});
