import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LanguageProvider } from '../../context/LanguageContext';
import { AuthProvider, useAuth } from '../../context/AuthContext';
import { LoginGate } from './LoginGate';
import { isSsoDataMode } from '../../data/dataMode';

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

const TOKEN_KEY = 'procurement_api_session';
const SSO_CODES = ['SSO_AGENT_UNAVAILABLE', 'SSO_NOT_LOGGED_IN'];
const USER = {
  sso_id: 'alice01',
  user_id: '600001',
  employee_number: 'VH000001',
  employee_name: 'Alice Nguyen',
  department_code: 'D1',
  department_name: 'Maintenance',
  organization_id: '20001',
};
const session = (method: 'sso' | 'dev') => ({
  user: USER,
  auth_method: method,
  expires_at: '2030-01-01T00:00:00Z',
  role: 'REQUESTOR',
  is_super_admin: false,
});

type Reply = { status: number; body?: unknown } | 'network-error';
type Handler = (init: RequestInit | undefined) => Reply;

let routes: Record<string, Handler>;
/** Method and path of each call (the query is in `urls`). */
let calls: string[];
let urls: string[];

const json = (status: number, body?: unknown) => ({ status, body });
const problem = (status: number, code: string, detail = code) => json(status, { code, detail });

function installFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
      calls.push(key);
      urls.push(url);
      const handler = routes[key];
      if (!handler) throw new TypeError(`no route ${key}`);
      const reply = handler(init);
      if (reply === 'network-error') throw new TypeError('Failed to fetch');
      return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
        status: reply.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
}

const SignOutButton = () => {
  const { signOut } = useAuth();
  return (
    <button type="button" onClick={() => void signOut()}>
      sign-out
    </button>
  );
};

function renderGate() {
  return render(
    <LanguageProvider>
      <AuthProvider retryIntervalMs={60} checkIntervalMs={60_000}>
        <LoginGate>
          <div>APP CONTENT</div>
          <SignOutButton />
        </LoginGate>
      </AuthProvider>
    </LanguageProvider>,
  );
}

const config = (mode: 'sso', emsSimulated = false): Handler => () =>
  json(200, { mode, ems_simulated: emsSimulated, session_hours: 12, sso_agent_url: null, ssoid_source_configured: true, sso_login_required_codes: SSO_CODES });

describe('LoginGate', () => {
  beforeEach(() => {
    localStorage.clear();
    calls = [];
    urls = [];
    routes = {};
    installFetch();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('signs in with SSO automatically when there is no session', async () => {
    routes['GET /papi/api/v1/auth/config'] = config('sso');
    routes['POST /papi/api/v1/auth/login'] = () => json(200, { token: 'tok-1', ...session('sso') });

    renderGate();
    expect(await screen.findByText('APP CONTENT')).toBeTruthy();
    expect(localStorage.getItem(TOKEN_KEY)).toBe('tok-1');
  });

  it('sends the token of the SSO agent on this machine with the real SSO', async () => {
    // The agent of this machine (stand-in): answers a token for the asked request.
    class AgentSocket {
      onopen: (() => void) | null = null;
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor(readonly url: string) {
        queueMicrotask(() => this.onopen?.());
      }
      send(request: string) {
        queueMicrotask(() => this.onmessage?.({ data: `agent-token for ${this.url} ${request}` }));
      }
      close() {}
    }
    vi.stubGlobal('WebSocket', AgentSocket);
    let body: unknown;
    routes['GET /papi/api/v1/auth/config'] = () =>
      json(200, {
        mode: 'sso', session_hours: 12, sso_agent_url: 'ws://127.0.0.1:28083/', token_from_browser: true,
        agent_request: 'API?args=GETTOKEN', ssoid_source_configured: true, sso_login_required_codes: SSO_CODES,
      });
    routes['POST /papi/api/v1/auth/login'] = (init) => {
      body = JSON.parse(String(init?.body));
      return json(200, { token: 'tok-1', ...session('sso') });
    };

    renderGate();
    expect(await screen.findByText('APP CONTENT')).toBeTruthy();
    expect(body).toEqual({ sso_token: 'agent-token for ws://127.0.0.1:28083/ API?args=GETTOKEN' });
  });

  it('signs in with the Windows account through the /papi proxy in windows mode', async () => {
    routes['GET /papi/api/v1/auth/config'] = () =>
      json(200, {
        mode: 'windows', methods: ['windows'], session_hours: 12, sso_agent_url: null,
        ssoid_source_configured: true, sso_login_required_codes: SSO_CODES,
      });
    routes['GET /papi/api/v1/auth/windows'] = () =>
      json(200, { token: 'tok-win', ...session('sso'), auth_method: 'windows' });

    renderGate();
    expect(await screen.findByText('APP CONTENT')).toBeTruthy();
    // h: a fresh id per login, which ties the NTLM rounds together on the server
    expect(urls).toContainEqual(expect.stringMatching(/^\/papi\/api\/v1\/auth\/windows\?h=[0-9a-f]{32}$/));
    expect(localStorage.getItem(TOKEN_KEY)).toBe('tok-win');
    expect(isSsoDataMode()).toBe(true); // real data, as with SSO: lookups ask procurement-api
    expect(calls).not.toContain('POST /papi/api/v1/auth/login');
  });

  it('falls back to the Windows account when SSO fails (sso,windows)', async () => {
    routes['GET /papi/api/v1/auth/config'] = () =>
      json(200, {
        mode: 'sso', methods: ['sso', 'windows'], session_hours: 12,
        sso_agent_url: null, ssoid_source_configured: true, sso_login_required_codes: SSO_CODES,
      });
    routes['POST /papi/api/v1/auth/login'] = () => problem(502, 'SSO_EXCHANGE_FAILED', 'SSO refused the token');
    routes['GET /papi/api/v1/auth/windows'] = () =>
      json(200, { token: 'tok-win', ...session('sso'), auth_method: 'windows' });

    renderGate();
    expect(await screen.findByText('APP CONTENT')).toBeTruthy();
    expect(localStorage.getItem(TOKEN_KEY)).toBe('tok-win');
    expect(calls.indexOf('POST /papi/api/v1/auth/login')).toBeLessThan(
      calls.indexOf('GET /papi/api/v1/auth/windows'),
    );
  });

  it('keeps the SSO error when the Windows login fails too', async () => {
    routes['GET /papi/api/v1/auth/config'] = () =>
      json(200, {
        mode: 'sso', methods: ['sso', 'windows'], session_hours: 12,
        sso_agent_url: null, ssoid_source_configured: true, sso_login_required_codes: SSO_CODES,
      });
    routes['POST /papi/api/v1/auth/login'] = () => problem(503, 'SSO_AGENT_UNAVAILABLE', 'agent down');
    routes['GET /papi/api/v1/auth/windows'] = () =>
      problem(403, 'WINDOWS_DOMAIN_NOT_ALLOWED', 'not of the domain');

    renderGate();
    expect(await screen.findByText('Log in to SSO first')).toBeTruthy();
    expect(screen.getByText('SSO_AGENT_UNAVAILABLE')).toBeTruthy();
  });

  it('reuses a stored valid session without logging in again', async () => {
    localStorage.setItem(TOKEN_KEY, 'tok-old');
    routes['GET /papi/api/v1/auth/config'] = config('sso');
    routes['GET /papi/api/v1/auth/session'] = (init) =>
      (init?.headers as Record<string, string>).Authorization === 'Bearer tok-old' ? json(200, session('sso')) : json(401);

    renderGate();
    expect(await screen.findByText('APP CONTENT')).toBeTruthy();
    expect(calls).not.toContain('POST /papi/api/v1/auth/login');
  });

  it('logs in again when the stored session expired', async () => {
    localStorage.setItem(TOKEN_KEY, 'tok-expired');
    routes['GET /papi/api/v1/auth/config'] = config('sso');
    routes['GET /papi/api/v1/auth/session'] = () => problem(401, 'UNAUTHORIZED');
    routes['POST /papi/api/v1/auth/login'] = () => json(200, { token: 'tok-new', ...session('sso') });

    renderGate();
    expect(await screen.findByText('APP CONTENT')).toBeTruthy();
    expect(localStorage.getItem(TOKEN_KEY)).toBe('tok-new');
  });

  it('asks to log in to SSO and retries automatically until SSO is available', async () => {
    let attempts = 0;
    routes['GET /papi/api/v1/auth/config'] = config('sso');
    routes['POST /papi/api/v1/auth/login'] = () => {
      attempts++;
      return attempts < 3
        ? problem(503, 'SSO_AGENT_UNAVAILABLE', 'agent down')
        : json(200, { token: 'tok-2', ...session('sso') });
    };

    renderGate();
    expect(await screen.findByText('Log in to SSO first')).toBeTruthy();
    expect(screen.getByText('SSO_AGENT_UNAVAILABLE')).toBeTruthy();
    expect(await screen.findByText('APP CONTENT', {}, { timeout: 3000 })).toBeTruthy();
    expect(attempts).toBe(3);
  });

  it('shows a configuration error without retrying in a loop', async () => {
    routes['GET /papi/api/v1/auth/config'] = config('sso');
    routes['POST /papi/api/v1/auth/login'] = () => problem(503, 'SSOID_SOURCE_NOT_CONFIGURED', 'not configured');

    renderGate();
    expect(await screen.findByText('Sign-in failed')).toBeTruthy();
    expect(screen.getByText(/could not be read from EMS/)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 200));
    expect(calls.filter((c) => c.startsWith('POST')).length).toBe(1);
  });

  it('opens the SSO diagnostic from the error screen', async () => {
    routes['GET /papi/api/v1/auth/config'] = config('sso');
    routes['POST /papi/api/v1/auth/login'] = () => problem(502, 'SSOID_NOT_FOUND', 'no ssoId');
    routes['POST /papi/api/v1/auth/sso/diagnose'] = () =>
      json(200, {
        mode: 'sso',
        ok: false,
        code: 'SSOID_NOT_FOUND',
        detail: 'no ssoId',
        sso_id: null,
        start_url: 'http://ems.test/ems/start',
        ssoid_source: 'page:/ems/start|x',
        sso_agent_url: 'ws://127.0.0.1:28083/',
        agent_request: 'sso://im.test/GETTOKEN',
        agent_origin: 'http://ems.test',
        steps: [
          { step: 'open_start', ok: true, detail: '', status_code: 200, url: 'http://ems.test/ems/start', cookie_names: ['JSESSIONID'] },
          { step: 'sso_id', ok: false, detail: 'got the SSO login page', status_code: 200, url: null, cookie_names: [] },
        ],
      });

    renderGate();
    fireEvent.click(await screen.findByRole('button', { name: /SSO diagnostic/ }));
    fireEvent.click(screen.getByRole('button', { name: /Run SSO diagnostic/ }));
    expect(await screen.findByText('SSO sign-in fails')).toBeTruthy();
    expect(screen.getByText('1. Open the start page')).toBeTruthy();
    expect(screen.getByText('got the SSO login page')).toBeTruthy();
    expect(screen.getByText('JSESSIONID')).toBeTruthy();
  });

  it('has no typed-ssoId login, and points to the simulated SSO when EMS is simulated', async () => {
    routes['GET /papi/api/v1/auth/config'] = config('sso', true);
    routes['POST /papi/api/v1/auth/login'] = () => problem(401, 'SSO_NOT_LOGGED_IN', 'nobody logged in');

    renderGate();
    expect(await screen.findByText('Log in to SSO first')).toBeTruthy();
    expect(screen.getByTestId('simulated-sso-hint').textContent).toContain('/admin/sso/ui');
    expect(screen.queryByLabelText('ssoId')).toBeNull();
    const logins = calls.filter((c) => c === 'POST /papi/api/v1/auth/login');
    expect(logins.length).toBeGreaterThanOrEqual(1);
  });

  it('reports an unreachable API and recovers', async () => {
    let up = false;
    routes['GET /papi/api/v1/auth/config'] = () => (up ? config('sso')(undefined) : 'network-error');
    routes['POST /papi/api/v1/auth/login'] = () => json(200, { token: 'tok-3', ...session('sso') });

    renderGate();
    expect(await screen.findByText('Login service unavailable')).toBeTruthy();
    up = true;
    expect(await screen.findByText('APP CONTENT', {}, { timeout: 3000 })).toBeTruthy();
  });

  it('does not sign in again silently after signing out', async () => {
    routes['GET /papi/api/v1/auth/config'] = config('sso');
    routes['POST /papi/api/v1/auth/login'] = () => json(200, { token: 'tok-4', ...session('sso') });
    routes['POST /papi/api/v1/auth/logout'] = () => json(204);

    renderGate();
    fireEvent.click(await screen.findByText('sign-out'));
    expect(await screen.findByText('You are signed out')).toBeTruthy();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    await new Promise((r) => setTimeout(r, 200));
    expect(calls.filter((c) => c === 'POST /papi/api/v1/auth/login').length).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: /sign in with sso/i }));
    await waitFor(() => expect(screen.getByText('APP CONTENT')).toBeTruthy());
  });
});
