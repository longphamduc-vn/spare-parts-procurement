/**
 * Client of procurement-api (login, roles, people; later the business data).
 * Base path: /papi, proxied to procurement-api by Vite (dev) and nginx (Docker).
 */

const API_BASE = (import.meta.env.VITE_PROCUREMENT_API_URL || '/papi').replace(/\/$/, '');
/** Full URL of an API path (e.g. for <img src> of a drawing image, served without a token). */
export const apiUrl = (path: string) => `${API_BASE}${path}`;

/** How a session was opened; 'dev' only on a session opened before the dev login was removed. */
export type AuthMode = LoginMethod | 'dev';

/** 'sso': authApi.login with the agent's token; 'windows': authApi.windowsLogin. */
export type LoginMethod = 'sso' | 'windows';

export interface AuthConfig {
  /** The first login method; older servers send only this. */
  mode: LoginMethod;
  /** Login methods in the order to try them: 'sso,windows' falls back to Windows when SSO fails. */
  methods?: LoginMethod[];
  windows_login_port?: number | null;
  /** EMS or SSO settings point at ems-simulation (the header shows SIMULATED EMS). */
  ems_simulated?: boolean;
  session_hours: number;
  sso_agent_url: string | null;
  /** The browser asks the agent on its own machine (sso_agent_url) with agent_request and
   *  sends the token to login; off for the simulated SSO, which the server asks. */
  token_from_browser?: boolean;
  agent_request?: string;
  ssoid_source_configured: boolean;
  /** Error codes after which the user must log in to SSO on this machine (the page retries). */
  sso_login_required_codes: string[];
}

export interface SessionUser {
  sso_id: string;
  user_id: string;
  employee_number: string;
  employee_name: string;
  department_code: string;
  department_name: string;
  organization_id: string;
}

/** Same names as the web's UserRole. */
export type AppRole = 'ADMIN' | 'REQUESTOR' | 'LEC' | 'VIEWER';

export interface SessionInfo {
  user: SessionUser;
  auth_method: AuthMode;
  expires_at: string;
  /** Role granted in procurement-api; re-read on every session check. */
  role: AppRole;
  /** Always ADMIN (PROCUREMENT_API_SUPER_ADMINS); alone may grant ADMIN. */
  is_super_admin: boolean;
  /** A lead of their organisation node: reads their part where the role gives nothing. Older APIs omit it. */
  is_lead?: boolean;
  /** What the user may do: permission -> scope (ALL, DEPT, TEAM, PART, PROCESS, OWN). Older APIs omit it. */
  permissions?: Record<string, string>;
  /** Where the user works (Settings > Users & roles). Older APIs omit it. */
  position?: Position;
}

/** A user's place: department (from the team), team, part (empty = whole team), process. */
export interface Position {
  dept_code: string;
  team: string;
  /** Code of the team. */
  team_id: string;
  part: string;
  process: string;
}

/** Fields to change; a field left out keeps its value. Engineers send only process. */
export type PositionChange = Partial<Pick<Position, 'team' | 'part' | 'process'>>;

export interface UserRoleEntry {
  sso_id: string;
  role: AppRole;
  is_super_admin: boolean;
  /** false: the default role, nobody granted one. */
  granted: boolean;
  /** A lead of their organisation node (set in People). Older APIs omit it. */
  is_lead?: boolean;
  employee_name: string;
  employee_number: string;
  department_name: string;
  role_granted_by: string | null;
  role_granted_at: string | null;
  last_login_at: string | null;
  dept_code?: string;
  team?: string;
  part?: string;
  process?: string;
}

/** One change of a person's role or lead flag (Settings > Users & roles, ADMIN). */
export interface RoleChange {
  employee_no: string;
  field: 'role' | 'is_lead';
  /** A role code, or "true" / "false" for the lead flag; "" when there was none. */
  old_value: string;
  new_value: string;
  /** Employee number (else login name) of who changed it. */
  changed_by: string;
  changed_at: string;
}

export type LoginEventKind = 'login' | 'failed' | 'logout';

/** One line of the login log (Setup > Users & roles). */
export interface LoginEvent {
  at: string;
  event: LoginEventKind;
  method: 'sso' | 'windows';
  sso_id: string;
  employee_number: string;
  employee_name: string;
  /** Error code of a failed sign-in. */
  code: string;
  client_ip: string;
  user_agent: string;
}

export interface UserList {
  roles: AppRole[];
  default_role: AppRole;
  users: UserRoleEntry[];
}

export interface LoginResponse extends SessionInfo {
  token: string;
}

/** One step of the SSO diagnostic. Carries cookie names only, never values. */
export interface DiagnoseStep {
  step: string;
  ok: boolean;
  detail: string;
  status_code: number | null;
  url: string | null;
  cookie_names: string[];
}

export interface DiagnoseReport {
  mode: string;
  ok: boolean;
  code: string | null;
  detail: string | null;
  sso_id: string | null;
  start_url: string;
  ssoid_source: string;
  sso_agent_url: string;
  /** What the SSO program is asked for (sso.agent_target of the endpoint map) and the Origin sent. */
  agent_request: string;
  agent_origin: string;
  steps: DiagnoseStep[];
}

/** An API failure. `network` is true when procurement-api could not be reached at all. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail: string,
    readonly network = false,
    /** The whole problem+json body (e.g. `errors` of a rejected batch). */
    readonly body: Record<string, unknown> = {},
  ) {
    super(detail);
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
  apiKey?: string | null;
  signal?: AbortSignal;
  /** Another address of procurement-api than API_BASE (the Windows login, past the proxy). */
  base?: string;
  credentials?: RequestCredentials;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, token, apiKey, signal, base = API_BASE, credentials } = options;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (apiKey) headers['X-API-Key'] = apiKey;
  // The screen the user is on: OpsFlow Portal shows it on the workflow runs this call starts.
  if (token && typeof window !== 'undefined') headers['X-Screen'] = window.location.pathname;

  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      ...(credentials ? { credentials } : {}),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'procurement-api is not reachable.', true);
  }

  if (res.status === 204) return undefined as T;
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    // empty or non-JSON body
  }
  if (!res.ok) {
    const p = (payload ?? {}) as { code?: string; detail?: string } & Record<string, unknown>;
    // A proxy in front of a stopped API answers 502/504 without problem+json.
    const unreachable = !p.code && (res.status === 502 || res.status === 503 || res.status === 504);
    throw new ApiError(
      res.status,
      p.code || (unreachable ? 'NETWORK_ERROR' : `HTTP_${res.status}`),
      p.detail || (unreachable ? 'procurement-api is not reachable.' : res.statusText),
      unreachable,
      p,
    );
  }
  return payload as T;
}

export const authApi = {
  config: (signal?: AbortSignal) => request<AuthConfig>('/api/v1/auth/config', { signal }),
  session: (token: string, signal?: AbortSignal) =>
    request<SessionInfo>('/api/v1/auth/session', { token, signal }),
  /** ssoToken: from the SSO agent on this machine (config.token_from_browser). */
  login: (ssoToken?: string) =>
    request<LoginResponse>('/api/v1/auth/login', { method: 'POST', body: ssoToken ? { sso_token: ssoToken } : {} }),
  /** Windows mode: straight to procurement-api's port (NTLM breaks through the /papi proxy);
   *  the browser answers the Negotiate challenges with the user's Windows account. */
  windowsLogin: (port: number) =>
    request<LoginResponse>('/api/v1/auth/windows', {
      base: `${window.location.protocol}//${window.location.hostname}:${port}`,
      credentials: 'include',
    }),
  logout: (token: string) => request<void>('/api/v1/auth/logout', { method: 'POST', token }),
  /** Runs the SSO steps on the server. Open in development; otherwise needs the admin key (403). */
  diagnose: (adminKey?: string) =>
    request<DiagnoseReport>('/api/v1/auth/sso/diagnose', { method: 'POST', apiKey: adminKey || null }),
};

/** Users, roles and positions (ADMIN; LEC for their department). */
export const usersApi = {
  list: (token: string) => request<UserList>('/api/v1/users', { token }),
  grant: (token: string, ssoId: string, role: AppRole) =>
    request<UserRoleEntry>(`/api/v1/users/${encodeURIComponent(ssoId)}/role`, { method: 'PUT', token, body: { role } }),
  reset: (token: string, ssoId: string) =>
    request<UserRoleEntry>(`/api/v1/users/${encodeURIComponent(ssoId)}/role`, { method: 'DELETE', token }),
  history: (token: string) => request<{ changes: RoleChange[] }>('/api/v1/users/role-history', { token }),
  loginHistory: (token: string, filter: { ssoId?: string; event?: LoginEventKind | '' } = {}) => {
    const query = new URLSearchParams();
    if (filter.ssoId) query.set('sso_id', filter.ssoId);
    if (filter.event) query.set('event', filter.event);
    const qs = query.toString();
    return request<{ events: LoginEvent[] }>(`/api/v1/users/login-history${qs ? `?${qs}` : ''}`, { token });
  },
  setPosition: (token: string, ssoId: string, change: PositionChange) =>
    request<Position>(`/api/v1/users/${encodeURIComponent(ssoId)}/position`, { method: 'PUT', token, body: change }),
};

/** An item common to the processes of a department (marked by its LEC). */
export interface CommonItem {
  dept_code: string;
  item_code: string;
  marked_by: string;
  marked_at: string;
}

/** Common items: the user's department (ADMIN: every department). */
export const commonItemsApi = {
  list: (token: string) => request<{ items: CommonItem[] }>('/api/v1/common-items', { token }),
  mark: (token: string, code: string) =>
    request<CommonItem>(`/api/v1/common-items/${encodeURIComponent(code)}`, { method: 'PUT', token, body: {} }),
  unmark: (token: string, code: string) =>
    request<void>(`/api/v1/common-items/${encodeURIComponent(code)}`, { method: 'DELETE', token }),
};

/** A person of Settings > People, as procurement-api keeps it (design v7 `person`). */
export interface ApiPerson {
  employee_no: string;
  sso_id: string | null;
  name: string;
  email: string;
  phone: string;
  job_title: string;
  ems_dept_code: string;
  ems_user_id: string;
  ems_person_id: string;
  /** The node the person sits on; `team` and `part` follow from it. */
  org_code: string | null;
  /** The role as stored; `app_role` is the one that applies. */
  role: 'REQUESTOR' | 'LEC' | 'VIEWER' | 'ADMIN';
  is_lead: boolean;
  /** Default process: "" or one of `processes`. */
  process: string;
  processes: string[];
  team: string;
  /** PART node code; "" = the whole team. */
  part: string;
  /** Task codes (contact_duty). */
  duties: string[];
  contact_cc: string;
  note: string;
  is_active: boolean;
  source: 'MANUAL' | 'EMS' | 'IMPORT' | 'LOGIN';
  ems_synced_at: string | null;
  created_at: string;
  updated_at: string;
  app_role: AppRole | null;
  is_super_admin: boolean;
  app_role_granted: boolean;
  last_login_at: string | null;
}

/** A person of a People batch: workflow fields; a new person also its name, login and EMS fields. */
export interface ApiPersonBatchIn {
  employee_no: string;
  team: string;
  part: string;
  role: ApiPerson['role'];
  is_lead: boolean;
  processes: string[];
  process: string;
  duties: string[];
  contact_cc: string;
  note: string;
  is_active: boolean;
  /** As read, for a stored person. */
  updated_at?: string;
  name?: string;
  sso_id?: string | null;
  email?: string;
  phone?: string;
  job_title?: string;
  ems_dept_code?: string;
  ems_user_id?: string;
  ems_person_id?: string;
  source?: ApiPerson['source'];
}

/** Fields an admin sets (create: employee_no and name required). */
export interface ApiPersonInput {
  employee_no?: string;
  sso_id?: string | null;
  name?: string;
  email?: string;
  phone?: string;
  job_title?: string;
  ems_dept_code?: string;
  role?: string;
  is_lead?: boolean;
  process?: string;
  /** null or left out: the stored list is kept. */
  processes?: string[] | null;
  team?: string;
  part?: string;
  note?: string;
  is_active?: boolean;
}

export interface UpsertResult {
  created: string[];
  updated: string[];
  skipped: string[];
}

export interface EmsEmployeeSearch {
  employee_no?: string;
  employee_name?: string;
  email?: string;
  department?: string;
  department_code?: string;
}

/** One row of the EMS employee directory. `sso_id` is guessed from the e-mail. */
export interface EmsEmployee {
  employee_no: string;
  name: string;
  email: string;
  phone: string;
  title: string;
  department: string;
  department_code: string;
  ems_user_id: string;
  ems_person_id: string;
  enabled_flag: string;
  sso_id: string;
  /** Already in Settings > People. */
  in_list: boolean;
}

/** A refresh reads ops-workflow's directory dataset (ems_employees): no EMS call. */
export interface EmsRefreshResult {
  /** Department codes of the people loaded from EMS (to follow in employee-directory-sync). */
  departments: string[];
  updated: string[];
  /** People loaded from EMS who are not in the directory dataset. */
  not_found: string[];
  /** When the directory dataset was last written (search or sync). */
  directory_synced_at: string | null;
}

/** People (Settings > People). Reading: any session; changes and EMS: ADMIN sessions. */
export const personnelApi = {
  list: (token: string, signal?: AbortSignal) =>
    request<{ roles: string[]; duties: Record<string, string[]>; personnel: ApiPerson[] }>('/api/v1/personnel', { token, signal }),
  create: (token: string, person: ApiPersonInput) =>
    request<ApiPerson>('/api/v1/personnel', { method: 'POST', token, body: person }),
  update: (token: string, employeeNo: string, patch: ApiPersonInput) =>
    request<ApiPerson>(`/api/v1/personnel/${encodeURIComponent(employeeNo)}`, { method: 'PUT', token, body: patch }),
  remove: (token: string, employeeNo: string) =>
    request<void>(`/api/v1/personnel/${encodeURIComponent(employeeNo)}`, { method: 'DELETE', token }),
  bulk: (token: string, items: ApiPersonInput[], overwrite = false) =>
    request<UpsertResult>('/api/v1/personnel/bulk', { method: 'POST', token, body: { items, overwrite } }),
  emsSearch: (token: string, search: EmsEmployeeSearch) =>
    request<{ employees: EmsEmployee[] }>('/api/v1/personnel/ems/search', { method: 'POST', token, body: search }),
  emsImport: (
    token: string,
    employees: Omit<EmsEmployee, 'in_list'>[],
    defaults: { role: string; process: string; team: string },
  ) =>
    request<UpsertResult>('/api/v1/personnel/ems/import', { method: 'POST', token, body: { employees, ...defaults } }),
  emsRefresh: (token: string) =>
    request<EmsRefreshResult>('/api/v1/personnel/ems/refresh', { method: 'POST', token }),
  /** People edited in place: add, change, delete in one batch (all or nothing; 422 PERSONNEL_INVALID). */
  saveBatch: (token: string, upserts: ApiPersonBatchIn[], deletes: string[]) =>
    request<{ created: string[]; updated: string[]; deleted: string[] }>('/api/v1/personnel/batch', { method: 'POST', token, body: { upserts, deletes } }),
};

const TOKEN_KEY = 'procurement_api_session';

export const tokenStore = {
  get: (): string | null => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (token: string) => {
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch {
      // storage unavailable: the session lasts until the page reloads
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // ignore
    }
  },
};
