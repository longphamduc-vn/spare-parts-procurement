import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { OrgImportResult } from '../../../types/masterData';
import { ApiError } from '../../../services/procurementApi';
import { OrgImportError, masterApi } from '../../../services/masterApi';
import { OrgImportModal } from './OrgImportModal';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
const getToken = () => 'token';
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
const reload = vi.fn(async () => undefined);
vi.mock('../../../context/MasterDataContext', () => ({ useMasterData: () => ({ reload, processes: [] }) }));
const confirm = vi.fn();
vi.mock('../../common/Confirm', () => ({ useConfirm: () => confirm }));
const notify = vi.fn();
vi.mock('../../common/Toast', () => ({ useToast: () => notify }));
vi.mock('../../../services/masterApi', async (orig) => {
  const real = await orig<typeof import('../../../services/masterApi')>();
  return { ...real, masterApi: { ...real.masterApi, importOrg: vi.fn() } };
});
const importOrg = vi.mocked(masterApi.importOrg);

const PASTE = 'Department\tTeam\tPart\tUnit\tProcess\tBudget Team\nDept A\tTeam A\tPart A\tUnit A\tBD\tTeam A';
const budget = { budget_code: '', budget_name: '', ems_budget_code: '', ems_budget_name: '' };
const none = { added: [], changed: [], removed: [] };
const result = (over: Partial<OrgImportResult> = {}): OrgImportResult => ({
  dry_run: true,
  applied: false,
  departments: [{ code: 'D1', name: 'Dept A', teams: [{ ...budget, code: '70001', id: 'T1', name: 'Team A', parts: [] }] }],
  teams_without_department: [],
  rows: [{ row: 1, errors: [], warnings: [] }],
  changes: { departments: none, teams: { added: ['T1'], changed: [], removed: ['T0'] }, parts: none, units: none, processes: none },
  counts: { added: 1, changed: 0, removed: 1 },
  in_use: [],
  ...over,
});

const openPreview = (onClose = vi.fn()) => {
  render(<OrgImportModal onClose={onClose} />);
  fireEvent.change(screen.getByLabelText('Pasted table'), { target: { value: PASTE } });
  fireEvent.click(screen.getByText('Check rows'));
  return onClose;
};
const applyButton = () => screen.getByRole('button', { name: /Replace organisation/ });

describe('OrgImportModal', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('runs a dry run of the pasted rows and shows the tree that would be stored', async () => {
    importOrg.mockResolvedValueOnce(result());
    openPreview();
    expect(await screen.findByText('Team A')).toBeTruthy();
    expect(importOrg).toHaveBeenCalledWith('token', [{ department: 'Dept A', team: 'Team A', part: 'Part A', unit: 'Unit A', process: 'BD', budget_team: 'Team A' }], { dryRun: true });
    expect(screen.getByText('After the import: 1 added, 0 changed, 1 removed.')).toBeTruthy();
    expect((applyButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows row errors in rose and warnings in amber, and blocks the replace on errors', async () => {
    importOrg.mockResolvedValueOnce(result({
      rows: [{
        row: 1,
        errors: [{ code: 'NOT_IN_EMS', field: 'unit', message: "'Unit A' is not in EMS" }],
        warnings: [{ code: 'DEPARTMENT_SKIPPED', field: 'department', message: 'skipped' }],
      }],
    }));
    openPreview();
    const error = await screen.findByText('Unit: Not in the EMS department list (exact name)');
    expect(error.className).toContain('text-rose-600');
    expect(screen.getByText('Department: Department not in EMS: the team is kept without a department').className).toContain('text-amber-700');
    expect((applyButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Download rows with errors (1)')).toBeTruthy();
  });

  it('asks before replacing, with the counts per kind, then replaces, reloads and closes', async () => {
    importOrg.mockResolvedValueOnce(result()).mockResolvedValueOnce(result({ dry_run: false, applied: true }));
    confirm.mockResolvedValueOnce(true);
    const onClose = openPreview();
    await screen.findByText('Team A');
    fireEvent.click(applyButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ danger: true, details: ['Teams: 1 added, 0 changed, 1 removed'] }));
    expect(importOrg).toHaveBeenLastCalledWith('token', expect.any(Array), { dryRun: false });
    expect(reload).toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith('Organisation replaced: 1 added, 0 changed, 1 removed.');
  });

  it('does nothing when the confirm is cancelled', async () => {
    importOrg.mockResolvedValueOnce(result());
    confirm.mockResolvedValueOnce(false);
    openPreview();
    await screen.findByText('Team A');
    fireEvent.click(applyButton());
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(importOrg).toHaveBeenCalledTimes(1);
  });

  it('lists the entries still in use when the server refuses the replace (409)', async () => {
    importOrg.mockResolvedValueOnce(result()).mockRejectedValueOnce(
      new OrgImportError(new ApiError(409, 'ORG_IMPORT_IN_USE', 'in use', false, {
        in_use: [{ kind: 'teams', key: 'T0', name: 'Old Team', used_by: ['3 people'] }],
      })),
    );
    confirm.mockResolvedValueOnce(true);
    const onClose = openPreview();
    await screen.findByText('Team A');
    fireEvent.click(applyButton());
    expect(await screen.findByText('Teams Old Team: 3 people')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect((applyButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the row errors of a refused replace (422)', async () => {
    importOrg.mockResolvedValueOnce(result()).mockRejectedValueOnce(
      new OrgImportError(new ApiError(422, 'ORG_IMPORT_INVALID', 'invalid', false, {
        rows: [{ row: 1, errors: [{ code: 'AMBIGUOUS', field: 'team', message: 'x' }], warnings: [] }],
      })),
    );
    confirm.mockResolvedValueOnce(true);
    openPreview();
    await screen.findByText('Team A');
    fireEvent.click(applyButton());
    expect(await screen.findByText('Team: More than one EMS department has this name')).toBeTruthy();
    expect(screen.getByText('Nothing was saved: fix the rows with errors.')).toBeTruthy();
  });

  it('shows any other failed replace in the modal', async () => {
    importOrg.mockResolvedValueOnce(result()).mockRejectedValueOnce(new ApiError(500, 'BOOM', 'Server down'));
    confirm.mockResolvedValueOnce(true);
    const onClose = openPreview();
    await screen.findByText('Team A');
    fireEvent.click(applyButton());
    expect(await screen.findByText('Nothing was saved: Server down (BOOM)')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows a failed dry run instead of an empty preview', async () => {
    importOrg.mockRejectedValueOnce(new ApiError(502, 'EMS_DOWN', 'EMS did not answer'));
    openPreview();
    expect(await screen.findByText('The check failed: EMS did not answer (EMS_DOWN)')).toBeTruthy();
  });
});
