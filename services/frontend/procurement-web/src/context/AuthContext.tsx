import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { clearViewState } from '../hooks/useViewState';
import {
  ApiError, AuthConfig, LoginMethod, LoginResponse, SessionInfo, authApi, tokenStore,
} from '../services/procurementApi';
import { tokenFromAgent } from '../services/ssoAgent';

/**
 * Login state machine with automatic checks:
 *  - on start: read the login mode, check the stored session, otherwise log in with SSO silently;
 *  - SSO not available on this machine (agent off / not logged in): ask the user to log in to
 *    SSO and retry automatically;
 *  - while logged in: re-check the session periodically and when the window regains focus;
 *    an expired session logs in again (silently with SSO).
 * Login is always through SSO: machines without the real SSO point the EMS and SSO settings at
 * ems-simulation (simulated SSO). With the real SSO the browser gets the token from the agent on
 * the user's machine; the server's own agent would name whoever is logged in there.
 * The Windows login (config.methods) stands in for SSO: the browser's Windows account, checked
 * by the API; with 'sso,windows' it is tried when SSO fails.
 */
export type AuthStatus =
  | 'disabled' // auth switched off (tests)
  | 'checking'
  | 'signing-in'
  | 'authenticated'
  | 'sso-required' // user must log in to SSO on this machine; retried automatically
  | 'signed-out'
  | 'unreachable' // procurement-api down; retried automatically
  | 'error';

export interface AuthError {
  code: string;
  detail: string;
}

interface AuthContextValue {
  status: AuthStatus;
  config: AuthConfig | null;
  session: SessionInfo | null;
  error: AuthError | null;
  /** When the next automatic retry runs (sso-required / unreachable). */
  nextRetryAt: number | null;
  /** SSO login now (retry button, or after signing out). */
  signInWithSso: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Start over: read the config and check the session. */
  recheck: () => Promise<void>;
  /** Re-read the session now (e.g. after a role change). */
  refreshSession: () => Promise<void>;
  /** Bearer token of the session, for calls to procurement-api. */
  getToken: () => string | null;
}

const DISABLED: AuthContextValue = {
  status: 'disabled',
  config: null,
  session: null,
  error: null,
  nextRetryAt: null,
  signInWithSso: async () => {},
  signOut: async () => {},
  recheck: async () => {},
  refreshSession: async () => {},
  getToken: () => null,
};

const AuthContext = createContext<AuthContextValue>(DISABLED);

/** Token from the agent on this machine when the server asks for it, else none. */
const browserSsoToken = (cfg: AuthConfig | null): Promise<string | undefined> =>
  cfg?.token_from_browser
    ? tokenFromAgent(cfg.sso_agent_url ?? '', cfg.agent_request ?? '')
    : Promise.resolve(undefined);

/** Login methods in the order to try them (servers before `methods` send only `mode`). */
const loginMethods = (cfg: AuthConfig | null): LoginMethod[] =>
  cfg?.methods?.length ? cfg.methods : [cfg?.mode ?? 'sso'];

/** One login attempt with one method. */
const loginWith = async (method: LoginMethod, cfg: AuthConfig | null): Promise<LoginResponse> =>
  method === 'windows' && cfg?.windows_login_port
    ? authApi.windowsLogin(cfg.windows_login_port)
    : authApi.login(await browserSsoToken(cfg));

/**
 * Each method in turn until one logs in (SSO first, then the Windows account). When all fail,
 * the first method's error is kept: SSO's codes let the page ask the user to log in to SSO and retry.
 */
const loginInTurn = async (cfg: AuthConfig | null): Promise<LoginResponse> => {
  let firstError: unknown = null;
  for (const method of loginMethods(cfg)) {
    try {
      return await loginWith(method, cfg);
    } catch (err) {
      firstError ??= err;
    }
  }
  throw firstError;
};

/** The session part of a login response (everything but the token). */
const sessionOf = ({ token: _token, ...info }: LoginResponse): SessionInfo => info;

const toAuthError = (err: unknown): AuthError =>
  err instanceof ApiError
    ? { code: err.code, detail: err.detail }
    : { code: 'UNKNOWN', detail: err instanceof Error ? err.message : String(err) };

interface AuthProviderProps {
  children: React.ReactNode;
  /** Skip login entirely (tests only). */
  disabled?: boolean;
  /** Session re-check interval while logged in. */
  checkIntervalMs?: number;
  /** Retry interval while SSO is missing or the API is unreachable. */
  retryIntervalMs?: number;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({
  children,
  disabled = false,
  checkIntervalMs = 5 * 60_000,
  retryIntervalMs = 10_000,
}) => {
  const [status, setStatus] = useState<AuthStatus>(disabled ? 'disabled' : 'checking');
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [error, setError] = useState<AuthError | null>(null);
  const [nextRetryAt, setNextRetryAt] = useState<number | null>(null);
  // Bumped on every failed attempt: React may batch "signing-in" -> "sso-required" into no
  // visible status change, and the retry timer must be re-armed anyway.
  const [failures, setFailures] = useState(0);

  const tokenRef = useRef<string | null>(tokenStore.get());
  const configRef = useRef<AuthConfig | null>(null);
  const busyRef = useRef(false);

  const setToken = (token: string | null) => {
    tokenRef.current = token;
    if (token) tokenStore.set(token);
    else tokenStore.clear();
  };

  const fail = useCallback((err: unknown, cfg: AuthConfig | null) => {
    const e = toAuthError(err);
    setError(e);
    setSession(null);
    setFailures((n) => n + 1);
    if (err instanceof ApiError && err.network) setStatus('unreachable');
    else if (cfg?.sso_login_required_codes.includes(e.code)) setStatus('sso-required');
    else setStatus('error');
  }, []);

  const signInWithSso = useCallback(async () => {
    const cfg = configRef.current;
    if (busyRef.current) return;
    busyRef.current = true;
    setStatus('signing-in');
    try {
      const res = await loginInTurn(cfg);
      setToken(res.token);
      setSession(sessionOf(res));
      setError(null);
      setStatus('authenticated');
    } catch (err) {
      fail(err, cfg);
    } finally {
      busyRef.current = false;
    }
  }, [fail]);


  const recheck = useCallback(async () => {
    if (disabled) return;
    setStatus('checking');
    let cfg: AuthConfig;
    try {
      cfg = await authApi.config();
      configRef.current = cfg;
      setConfig(cfg);
    } catch (err) {
      fail(err, null);
      return;
    }
    const token = tokenRef.current;
    if (token) {
      try {
        const info = await authApi.session(token);
        setSession(info);
        setError(null);
        setStatus('authenticated');
        return;
      } catch (err) {
        if (err instanceof ApiError && err.network) {
          fail(err, cfg);
          return;
        }
        setToken(null); // expired or revoked
      }
    }
    // Without a valid session: SSO, silently.
    await signInWithSso();
  }, [disabled, fail, signInWithSso]);

  const signOut = useCallback(async () => {
    const token = tokenRef.current;
    setToken(null);
    setSession(null);
    setError(null);
    clearViewState(); // screens kept for return (Q-Code results...) belong to this user
    if (token) {
      try {
        await authApi.logout(token);
      } catch {
        // the token is dropped locally either way
      }
    }
    // No silent SSO right after signing out: wait for the user.
    setStatus('signed-out');
  }, []);

  // Start.
  useEffect(() => {
    if (!disabled) void recheck();
  }, [disabled, recheck]);

  // Automatic retry while SSO is missing or the API is down.
  useEffect(() => {
    if (status !== 'sso-required' && status !== 'unreachable') {
      setNextRetryAt(null);
      return;
    }
    setNextRetryAt(Date.now() + retryIntervalMs);
    const id = window.setTimeout(() => {
      void (status === 'unreachable' || !configRef.current ? recheck() : signInWithSso());
    }, retryIntervalMs);
    return () => window.clearTimeout(id);
  }, [status, failures, retryIntervalMs, recheck, signInWithSso]);

  const refreshSession = useCallback(async () => {
    const token = tokenRef.current;
    if (!token) return;
    try {
      setSession(await authApi.session(token));
    } catch (err) {
      if (err instanceof ApiError && err.network) return; // transient: keep the session
      setToken(null);
      await signInWithSso();
    }
  }, [signInWithSso]);

  const getToken = useCallback(() => tokenRef.current, []);

  // Session check while logged in: periodic and on focus (also picks up role changes).
  useEffect(() => {
    if (status !== 'authenticated') return;
    const check = refreshSession;
    const id = window.setInterval(() => void check(), checkIntervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [status, checkIntervalMs, refreshSession]);

  // While waiting for SSO, coming back to the window retries at once.
  useEffect(() => {
    if (status !== 'sso-required') return;
    const onFocus = () => void signInWithSso();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [status, signInWithSso]);

  const value = useMemo<AuthContextValue>(
    () =>
      disabled
        ? DISABLED
        : {
            status, config, session, error, nextRetryAt,
            signInWithSso, signOut, recheck, refreshSession, getToken,
          },
    [disabled, status, config, session, error, nextRetryAt, signInWithSso, signOut, recheck,
      refreshSession, getToken],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => useContext(AuthContext);
