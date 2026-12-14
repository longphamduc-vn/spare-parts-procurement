import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { LanguageProvider } from '../context/LanguageContext';
import { LoginGate } from '../components/auth/LoginGate';
import { ServerConfigLoader } from '../components/auth/ServerConfigLoader';
import { usePersistentState } from '../hooks/usePersistentState';
import { ApiError } from './procurementApi';
import { ConfigStore, configStore } from './configStore';

describe('ConfigStore', () => {
  it('saves with the version read, the latest value last, and reloads after a refusal', async () => {
    let version: number | null = null;
    const saved: unknown[] = [];
    const api = {
      list: vi.fn(async () => ({ items: version === null ? {} : { 'sla-policy': { value: 'server', version } } })),
      save: vi.fn(async (_t: string, _k: string, v: number | null, value: unknown) => {
        if (v !== version) throw new ApiError(409, 'CONFIG_CHANGED', 'changed');
        saved.push(value);
        version = (version ?? 0) + 1;
        return { version };
      }),
    };
    const store = new ConfigStore(api as never);
    await store.load(() => 'tok');
    expect(store.isActive).toBe(true);
    expect(store.entry('sla-policy')).toBeUndefined();

    store.set('sla-policy', 'a');
    store.set('sla-policy', 'b'); // while the first save runs
    await store.settled();
    expect(api.save.mock.calls.map((c) => [c[2], c[3]])).toEqual([[null, 'a'], [1, 'b']]);
    expect(store.entry('sla-policy')).toEqual({ value: 'b', version: 2 });

    version = 9; // someone else saved
    store.set('sla-policy', 'c');
    await store.settled();
    await waitFor(() => expect(store.error).toContain("'sla-policy' not saved"));
    expect(store.entry('sla-policy')).toEqual({ value: 'server', version: 9 });

    store.deactivate();
    expect(store.entry('sla-policy')).toBeUndefined();
  });
});

// ---------------------------------------------------------------- through usePersistentState

const store: Record<string, string> = {};
const storageMock = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => { store[k] = String(v); },
  removeItem: (k: string) => { delete store[k]; },
  clear: () => Object.keys(store).forEach((k) => delete store[k]),
  key: (i: number) => Object.keys(store)[i] ?? null,
  get length() { return Object.keys(store).length; },
};
Object.defineProperty(window, 'localStorage', { value: storageMock, writable: true });
Object.defineProperty(globalThis, 'localStorage', { value: storageMock, writable: true });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const session = {
  user: { sso_id: 'lec01', user_id: '1', employee_number: 'VH000004', employee_name: 'Lec', department_code: 'D1', department_name: 'M', organization_id: '1' },
  auth_method: 'sso', expires_at: '2030-01-01T00:00:00Z', role: 'APPROVER', is_super_admin: false,
};

let puts: { url: string; body: any }[];
let hook: { reasons: string[]; setReasons: (v: string[]) => void; local: string; setLocal: (v: string) => void };

const Probe = () => {
  const [reasons, setReasons] = usePersistentState<string[]>('ops_procurement_demand_reasons_v2', ['default']);
  const [local, setLocal] = usePersistentState<string>('ops_procurement_current_process', 'PE', { raw: true });
  hook = { reasons, setReasons, local, setLocal };
  return null;
};

describe('settings through usePersistentState', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_AUTH_DISABLED', 'false');
    localStorage.clear();
    localStorage.setItem('procurement_api_session', 'token-1');
    puts = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (url === '/papi/api/v1/auth/config') return json({ mode: 'sso', session_hours: 12, sso_agent_url: null, ssoid_source_configured: true, sso_login_required_codes: [] });
      if (url === '/papi/api/v1/auth/session') return json(session);
      if (url === '/papi/api/v1/config') return json({ items: { 'demand-reasons': { value: ['BM', 'MP'], version: 3, updated_at: '', updated_by: 'x' } } });
      if (method === 'PUT') {
        const body = JSON.parse(String(init!.body));
        puts.push({ url, body });
        return json({ value: body.value, version: body.version + 1, updated_at: '', updated_by: 'lec01' });
      }
      return json({});
    }));
  });
  afterEach(() => {
    cleanup();
    configStore.deactivate();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('reads and saves shared settings on the server, other keys stay in the browser', async () => {
    render(<BrowserRouter><LanguageProvider><AuthProvider><LoginGate><ServerConfigLoader /><Probe /></LoginGate></AuthProvider></LanguageProvider></BrowserRouter>);
    await waitFor(() => expect(hook?.reasons).toEqual(['BM', 'MP']));

    act(() => hook.setReasons(['BM']));
    expect(hook.reasons).toEqual(['BM']);
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({ url: '/papi/api/v1/config/demand-reasons', body: { version: 3, value: ['BM'] } });

    act(() => hook.setLocal('PA'));
    expect(hook.local).toBe('PA');
    await configStore.settled();
    expect(puts).toHaveLength(1);
  });
});
