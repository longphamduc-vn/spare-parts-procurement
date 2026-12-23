/** A process renamed in Settings shows its new name on the screens that only store its code. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../App';
import { clearViewState } from '../../hooks/useViewState';
import type { ApiRow } from '../../services/masterApi';
import { json, signIn, type Answer } from './signedIn';

const stamp = { updated_by: 'VH000001', updated_at: '2026-12-01T00:00:00Z' };
let processes: ApiRow[];

const answer: Answer = (path, method, body) => {
  const url = path.split('?')[0];
  if (url.startsWith('/master/processes') && method !== 'GET') {
    const { upserts } = body as { upserts: ApiRow[] };
    processes = processes.map((p) => ({ ...p, ...upserts.find((u) => u.code === p.code) }));
    return json({ created: [], updated: upserts.map((u) => u.code), deleted: [] });
  }
  if (url.startsWith('/master/processes')) return json({ items: processes });
  if (url === '/org') return json({ items: [
    { code: '20001', level: 'PLANT', parent_code: null, own: [] }, { code: 'D1', level: 'DEPARTMENT', parent_code: '20001', own: [] },
    { code: 'T1', level: 'TEAM', parent_code: 'D1', own: ['PA'] },
  ].map(({ own, ...n }) => ({
    ...n, ems_code: null, ems_name: '', budget_code: null, is_active: true, note: '', processes: own, own_processes: own,
    team_code: '', dept_code: '', effective_budget_code: '', created_at: null, ...stamp,
  })) });
  return undefined;
};

describe('a renamed process', () => {
  beforeEach(() => {
    clearViewState();
    processes = [{ code: 'PA', name: 'Press', is_active: true, note: '', ...stamp }] as unknown as ApiRow[];
    signIn('ADMIN', answer);
    window.history.replaceState({}, '', '/setup/processes');
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('shows its new name in the header and on the organisation tree without a page reload', async () => {
    render(<App />);
    const table = await screen.findByRole('table', { name: 'Processes' }, { timeout: 8000 });
    fireEvent.click(await within(table).findByText('Press'));
    fireEvent.change(await screen.findByDisplayValue('Press'), { target: { value: 'Lamination' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(processes[0].name).toBe('Lamination'));

    await waitFor(() => expect(within(screen.getByLabelText('Process')).getByRole('option', { name: 'PA (Lamination)' })).toBeTruthy());
    fireEvent.keyDown(document, { key: 'Escape' }); // the process drawer
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('tab', { name: 'Organisation' }));
    await screen.findAllByTitle('T1', {}, { timeout: 8000 });
    expect(screen.getAllByText('Lamination').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('Press')).toEqual([]);
  }, 20000);
});
