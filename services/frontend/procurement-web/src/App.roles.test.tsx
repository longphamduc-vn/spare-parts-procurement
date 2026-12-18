import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from './App';
import { clearViewState } from './hooks/useViewState';

// jsdom on this Node version exposes no usable localStorage (same mock as App.smoke.test.tsx).
const store: Record<string, string> = {};
const storageMock = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => {
    store[k] = String(v);
  },
  removeItem: (k: string) => {
    delete store[k];
  },
  clear: () => Object.keys(store).forEach((k) => delete store[k]),
  key: (i: number) => Object.keys(store)[i] ?? null,
  get length() {
    return Object.keys(store).length;
  },
};
Object.defineProperty(window, 'localStorage', { value: storageMock, writable: true });
Object.defineProperty(globalThis, 'localStorage', { value: storageMock, writable: true });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const user = (ssoId: string, name: string, number: string) => ({
  sso_id: ssoId,
  user_id: '1',
  employee_number: number,
  employee_name: name,
  department_code: 'D1',
  department_name: 'Maintenance',
  organization_id: '20001',
});

const entry = (ssoId: string, name: string, role: string, extra: Record<string, unknown> = {}) => ({
  sso_id: ssoId,
  role,
  is_super_admin: false,
  granted: false,
  employee_name: name,
  employee_number: '',
  department_name: 'Maintenance',
  role_granted_by: null,
  role_granted_at: null,
  last_login_at: null,
  ...extra,
});

let sessionBody: Record<string, unknown>;
let puts: { url: string; body: unknown }[];
let aliceRole: string;

function installFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (url === '/papi/api/v1/auth/config') {
        return json({ mode: 'sso', session_hours: 12, sso_agent_url: null, ssoid_source_configured: true, sso_login_required_codes: [] });
      }
      if (url === '/papi/api/v1/auth/session') return json(sessionBody);
      if (url === '/papi/api/v1/users' && method === 'GET') {
        return json({
          roles: ['ADMIN', 'REQUESTOR', 'APPROVER', 'AUDITOR', 'VIEWER'],
          default_role: 'REQUESTOR',
          users: [
            entry('boss01', 'Boss One', 'ADMIN', { is_super_admin: true }),
            entry('alice01', 'Alice Nguyen', aliceRole, { granted: aliceRole !== 'REQUESTOR' }),
          ],
        });
      }
      if (url === '/papi/api/v1/users/alice01/role' && method === 'PUT') {
        const body = JSON.parse(String(init?.body));
        puts.push({ url, body });
        aliceRole = body.role;
        return json(entry('alice01', 'Alice Nguyen', aliceRole, { granted: true, role_granted_by: 'boss01' }));
      }
      // EMS stand-in for the business screens: no rows.
      return json({ params: { ErrorCode: '0', errorCode: '1' }, datasets: {} });
    }),
  );
}

describe('signed-in user and roles', () => {
  beforeEach(() => {
    clearViewState(); // every test starts like a fresh page
    vi.stubEnv('VITE_AUTH_DISABLED', 'false');
    localStorage.clear();
    localStorage.setItem('procurement_api_session', 'token-1');
    puts = [];
    aliceRole = 'REQUESTOR';
    installFetch();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    window.location.hash = '';
  });

  it('shows the real user and a fixed role; the URL cannot raise it', async () => {
    sessionBody = { user: user('alice01', 'Alice Nguyen', 'VH000001'), auth_method: 'sso', expires_at: '2030-01-01T00:00:00Z', role: 'REQUESTOR', is_super_admin: false };
    window.location.hash = '#/settings?role=ADMIN';
    render(<App />);

    const pill = await screen.findByTestId('header-user');
    expect(within(pill).getByText('Alice Nguyen')).toBeTruthy();
    expect(within(pill).getByText('VH000001')).toBeTruthy();
    expect(screen.getByTestId('header-role').textContent).toContain('Engineer');
    expect(screen.queryByLabelText('View as')).toBeNull();

    // No user management for a requestor: Settings shows no System group.
    // Settings loads lazily: slow when the whole suite runs in parallel.
    await screen.findByRole('group', { name: 'Settings groups' }, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: /^System/ })).toBeNull();
  });

  // Settings › Users only shows its title while it is rebuilt on the organisation tree.
  it.skip('lets the super admin grant a role', async () => {
    sessionBody = { user: user('boss01', 'Boss One', 'VH000009'), auth_method: 'sso', expires_at: '2030-01-01T00:00:00Z', role: 'ADMIN', is_super_admin: true };
    // A link saved from the old Settings still reaches Users & roles.
    window.location.hash = '#/settings/users';
    render(<App />);

    await screen.findByTestId('header-user');
    expect(screen.getByLabelText('Super admin')).toBeTruthy();
    expect(screen.getByLabelText('View as')).toBeTruthy(); // an ADMIN may view as another role

    // Settings loads lazily: slow when the whole suite runs in parallel.
    const row = await screen.findByTestId('user-row-alice01', {}, { timeout: 5000 });
    // The super admin's own role is fixed.
    expect(within(screen.getByTestId('user-row-boss01')).queryByRole('combobox')).toBeNull();

    fireEvent.change(within(row).getByLabelText('Role of alice01'), { target: { value: 'APPROVER' } });
    expect(await screen.findByText('alice01: LEC')).toBeTruthy();
    expect(puts).toEqual([{ url: '/papi/api/v1/users/alice01/role', body: { role: 'APPROVER' } }]);
  });
});
