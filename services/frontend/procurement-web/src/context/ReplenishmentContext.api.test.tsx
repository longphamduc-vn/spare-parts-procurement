/** Signed in, rules, groups, the cart, names and lead times are read from procurement-api and saved there. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { LanguageProvider } from './LanguageContext';
import { AuthProvider } from './AuthContext';
import { LoginGate } from '../components/auth/LoginGate';
import { ProcurementProvider } from './ProcurementContext';
import { ReplenishmentProvider, useReplenishment } from './ReplenishmentContext';
import type { ReplenishmentRule } from '../types';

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
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const session = {
  user: { sso_id: 'alice01', user_id: '1', employee_number: 'VH000001', employee_name: 'Alice', department_code: 'D1', department_name: 'M', organization_id: '1' },
  auth_method: 'sso', expires_at: '2030-01-01T00:00:00Z', role: 'REQUESTOR', is_super_admin: false,
};
const rule: ReplenishmentRule = {
  id: 'rule-1', itemCode: 'QDAA76348', team: 'TEAM_2', orderQty: 2, minStock: 1, ownerId: 'VH000001',
  ownerName: 'Alice', createdAt: '2026-12-01', updatedAt: '2026-12-01',
};

let calls: { method: string; url: string; body: any }[];

function installFetch() {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (url.includes('/replenishment/') || url.includes('/item-notes')) calls.push({ method, url, body });
    if (url === '/papi/api/v1/auth/config') return json({ mode: 'sso', session_hours: 12, sso_agent_url: null, ssoid_source_configured: true, sso_login_required_codes: [] });
    if (url === '/papi/api/v1/auth/session') return json(session);
    if (url === '/papi/api/v1/replenishment/rules') return json({ items: [{ document: rule, version: 4, updated_at: '', updated_by: '' }] });
    if (url.startsWith('/papi/api/v1/replenishment/') && method === 'GET') return json({ items: [] });
    if (url === '/papi/api/v1/item-notes' && method === 'GET') return json({ custom_names: { QDAA76348: 'Door sensor' }, lead_times: {} });
    if (method === 'PUT' && url.includes('/replenishment/')) return json({ document: body.document, version: (body.version ?? 0) + 1, updated_at: '', updated_by: 'alice01' });
    if (method === 'DELETE') return json(null, 204);
    if (method === 'PUT') return json({ kept: true });
    return json({ items: [], total: 0, personnel: [], roles: [], params: { ErrorCode: '0' }, datasets: {} });
  }));
}

let ctx: ReturnType<typeof useReplenishment>;
const Probe = () => {
  ctx = useReplenishment();
  return null;
};

describe('replenishment data on procurement-api', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_AUTH_DISABLED', 'false');
    localStorage.clear();
    localStorage.setItem('procurement_api_session', 'token-1');
    calls = [];
    installFetch();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('reads the data, then saves rule changes, deletions and names', async () => {
    render(
      <BrowserRouter><LanguageProvider><AuthProvider><LoginGate>
        <ProcurementProvider><ReplenishmentProvider><Probe /></ReplenishmentProvider></ProcurementProvider>
      </LoginGate></AuthProvider></LanguageProvider></BrowserRouter>,
    );
    await waitFor(() => expect(ctx?.rules.map((r) => r.id)).toEqual(['rule-1']));
    expect(ctx.customNames).toEqual({ QDAA76348: 'Door sensor' });
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);

    act(() => ctx.setRulesPaused(['rule-1'], true));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/rules/rule-1'))).toBe(true));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.body.version).toBe(4);
    expect(put.body.document.paused).toBe(true);

    act(() => ctx.setCustomName('QDAA76348', 'Door switch'));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/item-notes/QDAA76348'))).toBe(true));
    expect(calls.find((c) => c.url.endsWith('/item-notes/QDAA76348'))!.body).toEqual({ custom_name: 'Door switch' });

    act(() => ctx.removeRules(['rule-1']));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
    expect(calls.find((c) => c.method === 'DELETE')!.url).toContain('/rules/rule-1?version=5');
    expect(ctx.replenishmentError).toBeNull();
  });
});
