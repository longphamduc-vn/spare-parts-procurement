import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { permissionsFor, type Permissions } from '../../../utils/permissions';

const READER = { 'ops.read': 'ALL' };
const SUPER_ADMIN = { 'ops.read': 'ALL', 'ops.run': 'ALL', 'ops.database': 'ALL' };
let can: Permissions = permissionsFor('ADMIN', SUPER_ADMIN);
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
import { defaultTable } from './useDatabaseBrowser';
import { opsApi } from '../../../services/opsApi';
import type { DatabaseTable } from '../../../types/ops';

const TABLES: DatabaseTable[] = [
  { db: 'opsflow', table: 'runs', description: 'Workflow runs', row_count: 2, columns: ['run_id', 'inputs'] },
  { db: 'ems_sim', table: 'items', description: '', row_count: 5, columns: ['code'] },
];

function renderAt(path: string) {
  vi.spyOn(opsApi, 'health').mockResolvedValue({ status: 'ok', detail: '' });
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <Routes>
          <Route path="/ops/:tab" element={<OpsView />} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('Operations: connectors and database', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    can = permissionsFor('ADMIN', SUPER_ADMIN);
  });

  it('shows what the server found for each connector, and checks again on demand', async () => {
    const connectors = vi.spyOn(opsApi, 'connectors').mockResolvedValue([
      { name: 'ems', simulated: true, status: 'online', latency_ms: 12, http_status: 404, detail: '' },
      { name: 'sso', simulated: false, status: 'offline', latency_ms: null, http_status: null, detail: 'ConnectError' },
    ]);
    renderAt('/ops/connectors');
    expect(await screen.findByText('Reachable')).toBeTruthy();
    expect(screen.getByText('No answer')).toBeTruthy();
    expect(screen.getByText('simulated')).toBeTruthy();
    expect(screen.getByText('ConnectError')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Check again/ }));
    await waitFor(() => expect(connectors).toHaveBeenCalledTimes(2));
  });

  it('keeps the database tab from those without ops.database', () => {
    can = permissionsFor('ADMIN', READER);
    vi.spyOn(opsApi, 'runs').mockResolvedValue({ items: [], total: 0, limit: 50, offset: 0 });
    vi.spyOn(opsApi, 'workflows').mockResolvedValue([]);
    const tables = vi.spyOn(opsApi, 'databaseTables');
    renderAt('/ops/database');
    expect(screen.queryByRole('tab', { name: 'Database' })).toBeNull();
    expect(tables).not.toHaveBeenCalled();
  });

  it('pages a table from the server, searches on Enter and opens JSON cells', async () => {
    vi.spyOn(opsApi, 'databaseTables').mockResolvedValue(TABLES);
    const rows = vi.spyOn(opsApi, 'databaseRows').mockResolvedValue({
      db: 'opsflow', table: 'runs', columns: ['run_id', 'inputs'],
      rows: [{ run_id: 'r1', inputs: { codes: ['QC-S0001'] } }], total: 1, limit: 25, offset: 0,
    });
    renderAt('/ops/database');
    expect(await screen.findByText('r1')).toBeTruthy();
    expect(rows.mock.calls[0][1]).toMatchObject({ db: 'opsflow', table: 'runs', limit: 25, offset: 0 });

    fireEvent.change(screen.getByPlaceholderText(/Find in any column/), { target: { value: 'QC-S' } });
    fireEvent.submit(screen.getByPlaceholderText(/Find in any column/).closest('form') as HTMLFormElement);
    await waitFor(() => expect(rows.mock.calls[rows.mock.calls.length - 1]?.[1]).toMatchObject({ search: 'QC-S', offset: 0 }));

    fireEvent.click(screen.getByRole('button', { name: /View JSON/ }));
    expect(await screen.findByText(/"QC-S0001"/)).toBeTruthy();
  });

  it('opens the engine\'s step runs first, else its runs', () => {
    expect(defaultTable(TABLES)).toEqual({ db: 'opsflow', table: 'runs' });
    expect(defaultTable([TABLES[1]])).toEqual({ db: 'ems_sim', table: 'items' });
    expect(defaultTable([])).toBeNull();
  });
});
