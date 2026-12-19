import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { permissionsFor, type Permissions } from '../../../utils/permissions';
import { indexEmNos, type IntegrityIssue } from '../../../utils/masterData';
import type { EmNoRecord } from '../../../types/equipment';
import type { LineConfig } from '../../../types/masterData';
import type { TeamConfig } from '../../../types/personnel';
import { EquipmentPage } from './EquipmentPage';

const navigate = vi.fn();
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => navigate }));

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
vi.mock('../../../hooks/useViewState', async () => {
  const { useState } = await import('react');
  return { useViewState: <T,>(_key: string, initial: T) => useState<T>(initial) };
});
let perms: Permissions;
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => perms }));
const notify = vi.fn();
vi.mock('../../../context/ProcurementContext', () => ({ useProcurement: () => ({ currentTeam: 'ANY', currentProcess: 'ANY', teamsList: [] }) }));
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));
const confirm = vi.fn(async () => true);
vi.mock('../../common/Confirm', () => ({ useConfirm: () => confirm }));
const download = vi.fn();
vi.mock('../../../hooks/useDownloadTable', () => ({ useDownloadTable: () => download }));
vi.mock('./EmNoDrawer', async (orig) => {
  const real = await orig<typeof import('./EmNoDrawer')>();
  return { ...real, EmNoDrawer: (p: { initial: { emNo: string } }) => <div>EM No drawer {p.initial.emNo || 'new'}</div> };
});

const team: TeamConfig = {
  id: 'T1', name: 'Assembly Team 1', code: '70001', leadName: '', leadEmployeeId: '', assignedProcesses: ['PA'], assignedLines: ['#201'],
  location: '', active: true, budgetCode: '70001', budgetName: 'Assembly Team 1',
};
const line: LineConfig = { id: '#201', factoryId: 'HW', floor: '2', processes: ['PA', 'PB'], active: true };
const em = (n: string, over: Partial<EmNoRecord> = {}): EmNoRecord => ({
  id: `E${n}`, emNo: `HWBMTL21EC010${n}`, factory: 'HW', shop: 'B', groupLine: 'MTL', floor: '2', line: '#201',
  process: 'PA', machine: 'CLEAN', unit: 'LOADING', assembly: '', element: '', team: 'T1', ...over,
});
const emNos = [em('1'), em('2', { process: 'PB' }), em('3', { team: '' })];
const integrity: IntegrityIssue[] = [{ area: 'EM_NO', ref: 'HWBMTL21EC0103', message: 'EM No HWBMTL21EC0103: no team' }];
const saveBatch = vi.fn(async () => []);
const reload = vi.fn(async () => undefined);
vi.mock('../../../context/MasterDataContext', () => ({
  useMasterData: () => ({
    master: { teams: [team], emNos, lines: [line], processes },
    lines: [line], processes, integrity, emIndex, saveBatch, reload,
    sync: { mode: 'server', error: null, problems: [], saving: false },
  }),
}));
const processes = [{ code: 'PA', name: 'Assembly', active: true }, { code: 'PB', name: 'Bonding', active: true }];
const emIndex = indexEmNos(emNos);

const table = () => screen.getByRole('table', { name: 'Table' });
const rowOf = (text: string) => screen.getAllByText(text)[0].closest('tr')!;

describe('EquipmentPage: list, tree, drawers', () => {
  beforeEach(() => {
    perms = permissionsFor('ADMIN', { 'master.emno.edit': 'ALL', 'master.process_line.edit': 'ALL', 'master.budget.edit': 'ALL' });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('lists one row per EM No and filters with the chips', () => {
    render(<EquipmentPage />);
    expect(screen.getByText('3 of 3 EM Nos')).toBeTruthy();
    expect(within(table()).getAllByRole('row')).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: /Broken links/ }));
    expect(within(table()).getByText('HWBMTL21EC0103')).toBeTruthy();
    expect(within(table()).queryByText('HWBMTL21EC0101')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /No team/ }));
    expect(within(table()).getByText('HWBMTL21EC0103')).toBeTruthy();
    expect(screen.getByText('1 of 3 EM Nos')).toBeTruthy();
  });

  it('shows Line › Process › EM No in the tree and a line\'s models in its drawer', async () => {
    render(<EquipmentPage />);
    fireEvent.click(screen.getByRole('button', { name: /Tree/ }));
    const tree = screen.getByRole('table', { name: 'Tree' });
    expect(within(tree).getByText('#201')).toBeTruthy();
    expect(within(tree).getByText('3 EM Nos')).toBeTruthy();
    expect(within(tree).queryByText('HWBMTL21EC0101')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(within(tree).getByText('HWBMTL21EC0101')).toBeTruthy();

    fireEvent.click(within(tree).getByText('HWBMTL21EC0101'));
    expect(screen.getByText('EM No drawer HWBMTL21EC0101')).toBeTruthy();

    fireEvent.click(within(tree).getByText('#201'));
    // Models are edited on the Models tab: the drawer only reads them.
    fireEvent.click(screen.getByRole('button', { name: /Edit in Models/ }));
    expect(navigate).toHaveBeenCalledWith(expect.stringContaining('models'));
  });

  it('opens the drawer for a row and for a new EM No', () => {
    render(<EquipmentPage />);
    fireEvent.click(rowOf('HWBMTL21EC0102'));
    expect(screen.getByText('EM No drawer HWBMTL21EC0102')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /New EM No/ }));
    expect(screen.getByText('EM No drawer new')).toBeTruthy();
  });

});

describe('EquipmentPage: delete, import, read-only', () => {
  beforeEach(() => {
    perms = permissionsFor('ADMIN', { 'master.emno.edit': 'ALL', 'master.process_line.edit': 'ALL', 'master.budget.edit': 'ALL' });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('deletes the checked EM Nos after a confirm', async () => {
    render(<EquipmentPage />);
    fireEvent.click(screen.getByLabelText('Select HWBMTL21EC0101'));
    fireEvent.click(screen.getByRole('button', { name: /Delete/ }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Deleted 1 EM Nos'));
    expect(confirm).toHaveBeenCalled();
    expect(saveBatch).toHaveBeenCalledWith('equipment', [], ['HWBMTL21EC0101']);
  });

  it('imports pasted EM Nos: preview with row errors, then saves the good rows', async () => {
    render(<EquipmentPage />);
    fireEvent.click(screen.getByRole('button', { name: /Spreadsheet/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Import/ }));
    const paste = 'em_no\tprocess\tmachine\tteam\nHWBMTL21EC0104\tPA\tCLEAN\tAssembly Team 1\nHWBMTL21EC0105\tZZ\tCLEAN\tT1';
    fireEvent.change(screen.getByLabelText('Pasted table'), { target: { value: paste } });
    fireEvent.click(screen.getByText('Check rows'));
    expect(screen.getByText('New')).toBeTruthy();
    expect(screen.getByText('1 new · 0 update · 1 with errors')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Import 1 rows' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('EM Nos: 1 added, 0 updated, 1 rows skipped'));
    expect(saveBatch).toHaveBeenCalledWith('equipment', [expect.objectContaining({ em_no: 'HWBMTL21EC0104', team_code: 'T1' })], []);
  });

  it('read-only: a notice, no edit buttons and no checkboxes', () => {
    perms = permissionsFor('VIEWER');
    render(<EquipmentPage />);
    expect(screen.getByText('Lines are maintained by LEC; EM Nos by engineers and LEC.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /New EM No/ })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Spreadsheet/ }));
    expect(screen.getByRole('menuitem', { name: /Export/ })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Import/ })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Template/ })).toBeNull();
  });
});
