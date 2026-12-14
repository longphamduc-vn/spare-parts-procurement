/** Signed in, requisitions are read from procurement-api and every change is saved there. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { LanguageProvider } from './LanguageContext';
import { AuthProvider } from './AuthContext';
import { LoginGate } from '../components/auth/LoginGate';
import { ProcurementProvider, useProcurement } from './ProcurementContext';
import type { RequisitionItem } from '../types';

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
  user: { sso_id: 'alice01', user_id: '1', employee_number: 'VH000001', employee_name: 'Alice', department_code: 'D1', department_name: 'M', organization_id: '1' },
  auth_method: 'sso', expires_at: '2030-01-01T00:00:00Z', role: 'REQUESTOR', is_super_admin: false,
};
const stored: RequisitionItem = {
  id: 'req-1', code: 'REQ-2026-001', itemCode: 'QDAA76348', title: 'Sensor', category: 'Spare', quantity: 2, unit: 'EA',
  estimatedPrice: 1, currency: 'USD', status: 'SUBMITTED', priority: 'LOW', department: 'T', requestedBy: 'VH000001 (Alice)',
  requestorEmployeeId: 'VH000001', requestorName: 'Alice', createdAt: '2026-12-10T00:00:00Z', revision: 1, reviewHistory: [],
};

let calls: { method: string; url: string; body: any }[];
let version: number;

function installFetch() {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (url.includes('/api/v1/requisitions')) calls.push({ method, url, body });
    if (url === '/papi/api/v1/auth/config') return json({ mode: 'sso', session_hours: 12, sso_agent_url: null, ssoid_source_configured: true, sso_login_required_codes: [] });
    if (url === '/papi/api/v1/auth/session') return json(session);
    if (url.startsWith('/papi/api/v1/requisitions?')) return json({ items: [{ requisition: stored, version: 1, updated_at: '', updated_by: '' }], total: 1 });
    if (url === '/papi/api/v1/requisitions' && method === 'POST') {
      return json({ items: body.requisitions.map((r: RequisitionItem) => ({ requisition: { ...r, reviewHistory: [] }, version: 1, updated_at: '', updated_by: 'alice01' })), total: 1 }, 201);
    }
    if (url === '/papi/api/v1/requisitions/req-1' && method === 'PUT') {
      version += 1;
      const history = body.events.map((e: object) => ({ ...e, by: 'Alice (server)', at: '2026-12-11T01:00:00Z' }));
      return json({ requisition: { ...body.requisition, reviewHistory: history }, version, updated_at: '', updated_by: 'alice01' });
    }
    return json({ personnel: [], roles: [], items: [], params: { ErrorCode: '0' }, datasets: {} });
  }));
}

let ctx: ReturnType<typeof useProcurement>;
const Probe = () => {
  ctx = useProcurement();
  return null;
};

describe('requisitions on procurement-api', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_AUTH_DISABLED', 'false');
    localStorage.clear();
    localStorage.setItem('procurement_api_session', 'token-1');
    calls = [];
    version = 1;
    installFetch();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('reads the list, registers new requisitions and saves review steps', async () => {
    render(
      <BrowserRouter><LanguageProvider><AuthProvider><LoginGate>
        <ProcurementProvider><Probe /></ProcurementProvider>
      </LoginGate></AuthProvider></LanguageProvider></BrowserRouter>,
    );
    await waitFor(() => expect(ctx?.requisitions.map((r) => r.id)).toEqual(['req-1']));
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);

    // Withdrawn by its requestor: saved with the version read and the new step.
    let error: string | null = 'x';
    act(() => { error = ctx.reviewRequisition('req-1', 'WITHDRAW', { note: 'not needed' }); });
    expect(error).toBeNull();
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.body.version).toBe(1);
    expect(put.body.requisition.status).toBe('WITHDRAWN');
    expect(put.body.events.map((e: { action: string }) => e.action)).toEqual(['WITHDRAW']);
    // The server's stamped step is what the screen shows.
    await waitFor(() => expect(ctx.requisitions[0].reviewHistory?.[0]?.by).toBe('Alice (server)'));

    // A new requisition is registered.
    act(() => {
      ctx.addRequisition({ ...stored, code: 'QDAA76348', status: 'SUBMITTED', reviewHistory: undefined } as never);
    });
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.body.requisitions).toHaveLength(1);
    expect(post.body.requisitions[0].itemCode).toBe('QDAA76348');
    expect(ctx.requisitionsError).toBeNull();
  });
});
