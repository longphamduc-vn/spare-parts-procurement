import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../context/LanguageContext';
import { maskSsoId, shareableReport, SsoDiagnosticPanel } from './SsoDiagnosticPanel';
import type { DiagnoseReport } from '../../services/procurementApi';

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

const SSO_ID = '0123456789ABCDEF0123456789ABCDEF';
const REPORT: DiagnoseReport = {
  mode: 'sso',
  ok: true,
  code: null,
  detail: null,
  sso_id: SSO_ID,
  start_url: 'http://ems.test/ems/start',
  ssoid_source: 'page:/ems/start|x',
  sso_agent_url: 'ws://127.0.0.1:28083/',
  agent_request: 'sso://im.test/GETTOKEN',
  agent_origin: 'http://ems.test',
  steps: [
    { step: 'sso_agent', ok: true, detail: 'token received (40 chars)', status_code: null, url: null, cookie_names: [] },
    { step: 'ems_login', ok: true, detail: 'user Alice', status_code: null, url: null, cookie_names: [] },
  ],
};

function renderPanel() {
  return render(
    <LanguageProvider>
      <SsoDiagnosticPanel />
    </LanguageProvider>,
  );
}

describe('SsoDiagnosticPanel', () => {
  let keys: (string | null)[];

  beforeEach(() => {
    localStorage.clear();
    keys = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const key = (init?.headers as Record<string, string>)['X-API-Key'] ?? null;
        keys.push(key);
        const ok = key === 'admin-secret';
        return new Response(JSON.stringify(ok ? REPORT : { code: 'FORBIDDEN', detail: 'admin key required' }), {
          status: ok ? 200 : 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('asks for the admin key on 403, then shows the steps with the ssoId masked', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /Run SSO diagnostic/ }));
    expect(await screen.findByText(/admin key required/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Admin key'), { target: { value: 'admin-secret' } });
    fireEvent.click(screen.getByRole('button', { name: /Run SSO diagnostic/ }));
    expect(await screen.findByText('SSO sign-in works')).toBeTruthy();
    expect(keys).toEqual([null, 'admin-secret']);

    expect(screen.getByText('1. Token from the SSO program')).toBeTruthy();
    expect(screen.getByTestId('sso-diag-ssoid').textContent).toBe('0123…CDEF (32)');
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByTestId('sso-diag-ssoid').textContent).toBe(SSO_ID);
  });

  it('never puts the full ssoId in the shared report', () => {
    expect(maskSsoId('abc')).toBe('•••');
    const text = shareableReport(REPORT);
    expect(text).not.toContain(SSO_ID);
    expect(text).toContain('0123…CDEF (32)');
  });
});
