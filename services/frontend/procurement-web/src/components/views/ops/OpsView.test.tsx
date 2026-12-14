import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { permissionsFor, type Permissions } from '../../../utils/permissions';

const SUPER_ADMIN = { 'ops.read': 'ALL', 'ops.run': 'ALL', 'ops.database': 'ALL' };
let can: Permissions = permissionsFor('ADMIN');
const getToken = () => 't';

vi.mock('../../../context/LanguageContext', async () => {
  const { translator } = await import('../../../i18n/translate');
  const t = translator('en');
  return { useLanguage: () => ({ language: 'en', t }) };
});
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ getToken, session: null }) }));
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => can }));

import { ToastProvider } from '../../common/Toast';
import { OpsView } from './OpsView';
import { runErrorText, runFigures } from './DashboardTab';
import { defaultStepId } from './RunInspectorTab';
import { opsApi } from '../../../services/opsApi';
import { ApiError } from '../../../services/procurementApi';
import type { RunRecord } from '../../../types/ops';

const run = (over: Partial<RunRecord>): RunRecord => ({
  run_id: 'r1', workflow_name: 'item-sync', status: 'success', inputs: {}, outputs: {}, created_at: '2026-01-01T00:00:00Z', ...over,
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <Routes>
          <Route path="/" element={<div>home</div>} />
          <Route path="/ops/:tab" element={<OpsView />} />
          <Route path="/ops/run/:runId" element={<OpsView />} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('OpsView', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    can = permissionsFor('ADMIN');
  });

  it('sends anyone but a super admin away', () => {
    const runs = vi.spyOn(opsApi, 'runs');
    renderAt('/ops/runs');
    expect(screen.getByText('home')).toBeTruthy();
    expect(runs).not.toHaveBeenCalled();
  });

  it('shows the dashboard to a super admin', async () => {
    can = permissionsFor('ADMIN', SUPER_ADMIN);
    vi.spyOn(opsApi, 'health').mockResolvedValue({ status: 'ok', detail: '' });
    vi.spyOn(opsApi, 'workflows').mockResolvedValue([]);
    vi.spyOn(opsApi, 'runs').mockResolvedValue({
      items: [run({ run_id: 'r2', status: 'failed', error: { message: 'EMS said no' } }), run({})], total: 2, limit: 50, offset: 0,
    });
    renderAt('/ops/dashboard');
    expect(await screen.findByText('ops-workflow: up')).toBeTruthy();
    expect(await screen.findByText('EMS said no')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Dashboard' }).getAttribute('aria-selected')).toBe('true');
  });

  it('says why when Operations is not set up, instead of an empty screen', async () => {
    can = permissionsFor('ADMIN', SUPER_ADMIN);
    const notSetUp = new ApiError(503, 'OPS_CONSOLE_NOT_CONFIGURED', 'key missing');
    vi.spyOn(opsApi, 'health').mockRejectedValue(notSetUp);
    vi.spyOn(opsApi, 'workflows').mockRejectedValue(notSetUp);
    vi.spyOn(opsApi, 'runs').mockRejectedValue(notSetUp);
    renderAt('/ops/runs');
    expect((await screen.findAllByText(/PROCUREMENT_API_OPSFLOW_ADMIN_KEY is empty/)).length).toBeGreaterThan(0);
  });
});

describe('ops dashboard and inspector helpers', () => {
  it('computes the figures of the recent runs', () => {
    const f = runFigures([
      run({ status: 'success', started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:00:02Z' }),
      run({ status: 'failed' }),
      run({ status: 'running' }),
      run({ status: 'waiting_approval' }),
    ]);
    expect(f).toEqual({ total: 4, active: 2, failed: 1, succeeded: 1, successRate: 25, avgMs: 2000 });
    expect(runFigures([]).successRate).toBeNull();
  });

  it('shows a run error in one line', () => {
    expect(runErrorText(run({ error: { message: 'boom' } }))).toBe('boom');
    expect(runErrorText(run({ error: { failed_steps: ['a', 'b'] } }))).toBe('a, b');
    expect(runErrorText(run({}))).toBe('');
  });

  it('opens the failed step first', () => {
    const step = (step_id: string, status: string) => ({ step_id, status, attempt: 1, latency_ms: 1 });
    expect(defaultStepId([step('a', 'success'), step('b', 'failed')])).toBe('b');
    expect(defaultStepId([step('a', 'success')])).toBe('a');
    expect(defaultStepId([])).toBe('');
  });
});
