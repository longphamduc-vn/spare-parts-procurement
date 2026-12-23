/** A signed-in browser with a stand-in for procurement-api, for tests that cross several screens. */
import { vi } from 'vitest';
import type { UserRole } from '../../types/navigation';

const store: Record<string, string> = {};
// jsdom on this Node version exposes no usable localStorage.
const storageMock = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => { store[k] = String(v); },
  removeItem: (k: string) => { delete store[k]; },
  clear: () => Object.keys(store).forEach((k) => delete store[k]),
  key: (i: number) => Object.keys(store)[i] ?? null,
  get length() { return Object.keys(store).length; },
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const EMPTY_ANSWER = {
  items: [], personnel: [], roles: [], users: [], requisitions: [], custom_names: {}, lead_times: {}, total: 0,
  params: { ErrorCode: '0' }, datasets: {},
};

/** Answers a call of procurement-api (path without /papi/api/v1), or undefined: an empty answer. */
export type Answer = (path: string, method: string, body: unknown) => Response | undefined;

/** Signs in with the role; every call but the login goes to `answer`. Undo with vi.unstubAllGlobals / unstubAllEnvs. */
export function signIn(role: UserRole, answer: Answer = () => undefined): void {
  vi.stubGlobal('localStorage', storageMock);
  Object.defineProperty(window, 'localStorage', { value: storageMock, writable: true, configurable: true });
  vi.stubEnv('VITE_AUTH_DISABLED', 'false');
  localStorage.clear();
  localStorage.setItem('procurement_api_session', 'token-1');
  const session = {
    user: {
      sso_id: 'user01', user_id: '1', employee_number: 'VH000001', employee_name: 'Test User', department_code: 'D1',
      department_name: 'Maintenance', organization_id: '1',
    },
    auth_method: 'sso', expires_at: '2099-01-01T00:00:00Z', role, is_super_admin: role === 'ADMIN',
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = String(url).replace('/papi/api/v1', '');
    if (path === '/auth/config') {
      return json({ mode: 'sso', session_hours: 12, sso_agent_url: null, ssoid_source_configured: true, sso_login_required_codes: [] });
    }
    if (path === '/auth/session') return json(session);
    return answer(path, init?.method ?? 'GET', init?.body ? JSON.parse(String(init.body)) : undefined) ?? json(EMPTY_ANSWER);
  }));
}
