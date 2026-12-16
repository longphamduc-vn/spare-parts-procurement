import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EmsEmployeeSearchModal } from './EmsEmployeeSearchModal';
import { ApiError, type EmsEmployee } from '../../../services/procurementApi';
import { translator } from '../../../i18n/translate';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import type { TeamConfig } from '../../../types';

const EMPLOYEE: EmsEmployee = {
  employee_no: 'EMP-S001', name: 'Nguyen Van A', sso_id: 'nguyenvana01', title: 'Engineer', department: 'Team A', in_list: false,
} as EmsEmployee;
const TEAM: TeamConfig = {
  id: 'T1', name: 'Team A', code: 'T1', leadName: '', leadEmployeeId: '', assignedProcesses: ['PE'], assignedLines: [], location: '', active: true,
};
const emsImport = vi.fn();
const getToken = () => 'token';
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ session: null, getToken }) }));
vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ t: translator('en') }) }));
vi.mock('../../../context/MasterDataContext', () => ({ useMasterData: () => ({ parts: [], units: [] }) }));
vi.mock('../../../services/procurementApi', async (orig) => {
  const real = await orig<typeof import('../../../services/procurementApi')>();
  return {
    ...real,
    personnelApi: { ...real.personnelApi, emsSearch: vi.fn(async () => ({ employees: [EMPLOYEE] })), emsImport: (...a: unknown[]) => emsImport(...a) },
  };
});

interface GridProps {
  columns: GridColumn<unknown>[];
  onSave: (c: GridChanges) => Promise<GridSaveError[]>;
}
let grid: GridProps | undefined;
vi.mock('../../grid/DataGrid', () => ({
  DataGrid: (props: GridProps) => {
    grid = props;
    return null;
  },
}));

const search = async () => {
  render(<EmsEmployeeSearchModal open teamsList={[TEAM]} allProcesses={['PE']} onClose={vi.fn()} onImported={vi.fn()} />);
  fireEvent.click(screen.getByText('Search EMS'));
  await waitFor(() => expect(grid).toBeDefined());
  return grid as GridProps;
};

describe('EmsEmployeeSearchModal', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    grid = undefined;
  });

  it('offers every workflow role, Technician included', async () => {
    const { columns } = await search();
    expect(columns.find((c) => c.key === 'role')?.options?.map((o) => o.value)).toEqual(['ENGINEER', 'LEC', 'LEADER', 'TECHNICIAN']);
  });

  it('shows a refused process in words', async () => {
    const { onSave } = await search();
    emsImport.mockRejectedValueOnce(new ApiError(422, 'PROCESSES_NOT_IN_PART', 'Not a process of part P1: PE.'));
    const draft = { selected: true, employee_no: 'EMP-S001', role: 'TECHNICIAN', process: 'PE', team: 'Team A' };
    const message = "A process is not one of the person's part: Not a process of part P1: PE.";
    expect(await onSave({ upserts: [{ draft, key: 'EMP-S001', isNew: true }], deletes: [] })).toEqual([{ key: '', field: null, message }]);
    expect(emsImport).toHaveBeenCalledWith('token', [expect.objectContaining({ employee_no: 'EMP-S001' })], { role: 'TECHNICIAN', process: 'PE', team: 'Team A' });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(message));
  });
});
