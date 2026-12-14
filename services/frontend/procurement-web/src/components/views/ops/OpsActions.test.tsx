import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type React from 'react';
import { permissionsFor, type Permissions } from '../../../utils/permissions';

let can: Permissions = permissionsFor('ADMIN', { 'ops.read': 'ALL', 'ops.run': 'ALL' });
const getToken = () => 't';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken, session: null }) }));
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => can }));

import { ConfirmProvider } from '../../common/Confirm';
import { ToastProvider } from '../../common/Toast';
import { ApprovalPanel } from './ApprovalPanel';
import { RunActions } from './RunActions';
import { TriggerRunDrawer } from './TriggerRunDrawer';
import { opsApi } from '../../../services/opsApi';
import { ApiError } from '../../../services/procurementApi';
import type { RunRecord, WorkflowSummary } from '../../../types/ops';

const run = (over: Partial<RunRecord> = {}): RunRecord => ({
  run_id: 'r1', workflow_name: 'item-sync', status: 'failed', inputs: {}, outputs: {}, created_at: '2026-01-01T00:00:00Z', ...over,
});

const wrap = (ui: React.ReactElement) =>
  render(<MemoryRouter><ToastProvider><ConfirmProvider>{ui}</ConfirmProvider></ToastProvider></MemoryRouter>);

async function confirmDialog() {
  const dialog = await screen.findByRole('alertdialog');
  const buttons = within(dialog).getAllByRole('button');
  fireEvent.click(buttons[buttons.length - 1]);
}

describe('Operations actions', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    can = permissionsFor('ADMIN', { 'ops.read': 'ALL', 'ops.run': 'ALL' });
  });

  it('resumes a failed run after asking, and says so', async () => {
    const replay = vi.spyOn(opsApi, 'replay').mockResolvedValue({ run_id: 'r1', workflow_name: 'item-sync', status: 'pending', created_at: '' });
    const changed = vi.fn();
    wrap(<RunActions run={run()} onChanged={changed} />);
    fireEvent.click(screen.getByRole('button', { name: /Resume/ }));
    expect(replay).not.toHaveBeenCalled();
    await confirmDialog();
    await waitFor(() => expect(replay).toHaveBeenCalledWith('t', 'r1', false));
    expect(await screen.findByText('Run r1 resumed.')).toBeTruthy();
    expect(changed).toHaveBeenCalled();
  });

  it('shows why an action failed', async () => {
    vi.spyOn(opsApi, 'deleteLogs').mockRejectedValue(new ApiError(503, 'OPSFLOW_UNAVAILABLE', 'down'));
    wrap(<RunActions run={run()} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete log' }));
    await confirmDialog();
    expect(await screen.findByText(/ops-workflow does not answer/)).toBeTruthy();
  });

  it('offers no action without ops.run, and says why', () => {
    can = permissionsFor('ADMIN', { 'ops.read': 'ALL' });
    wrap(<RunActions run={run({ status: 'running' })} onChanged={vi.fn()} />);
    const cancel = screen.getByRole('button', { name: /Cancel run/ }) as HTMLButtonElement;
    expect(cancel.disabled).toBe(true);
    expect(cancel.title).toBe('Only super admins may do this.');
  });

  it('decides an approval with the comment typed', async () => {
    vi.spyOn(opsApi, 'approvals').mockResolvedValue({
      run_id: 'r1', status: 'waiting_approval', decisions: {},
      pending: [{ step_id: 'gate', waiting_since: null, assignees: [], message: 'Check prices' }],
    });
    const decide = vi.spyOn(opsApi, 'decide').mockResolvedValue({ run_id: 'r1', step_id: 'gate', decision: 'approve', decided_by: 'boss01', status: 'resumed' });
    const changed = vi.fn();
    wrap(<ApprovalPanel run={run({ status: 'waiting_approval' })} onChanged={changed} />);
    fireEvent.change(await screen.findByLabelText('Comment (optional)'), { target: { value: 'ok' } });
    fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith('t', 'r1', 'gate', 'approve', 'ok'));
    await waitFor(() => expect(changed).toHaveBeenCalled());
  });

  it('starts a run with typed inputs and refuses a missing one', async () => {
    const wf: WorkflowSummary = { name: 'item-check', version: '1', trigger_type: 'manual', inputs: { codes: { type: 'list', required: true } } };
    const start = vi.spyOn(opsApi, 'start').mockResolvedValue({ run_id: 'r9', workflow_name: 'item-check', status: 'pending', created_at: '' });
    const started = vi.fn();
    wrap(<TriggerRunDrawer workflow={wf} onClose={vi.fn()} onStarted={started} />);
    fireEvent.click(screen.getByRole('button', { name: /Start run/ }));
    expect(await screen.findByText('codes is required.')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'QC-S0001\nQC-S0002' } });
    fireEvent.click(screen.getByRole('button', { name: /Start run/ }));
    await waitFor(() => expect(started).toHaveBeenCalled());
    expect(start.mock.calls[0][2]).toEqual({ codes: ['QC-S0001', 'QC-S0002'] });
    expect(start.mock.calls[0][3]).toMatch(/^web-/);
  });
});
