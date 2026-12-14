/**
 * Shared settings on procurement-api (/api/v1/config, docs/sso-simulation-and-api-data-plan.md,
 * step 6): demand reasons, general policy, overdue alert thresholds, SG targets, Master Code and purchaser contacts, mail
 * templates, LEC reviewers.
 *
 * The screens keep reading and writing these through `usePersistentState` with their old
 * localStorage keys; signed in, the hook goes through this store instead: values read from the
 * server, every change saved there with the version read (one save per key at a time, the latest
 * value last). A key the server does not have yet keeps the screen's default until saved.
 * A refused save reloads every setting and is kept in `error`.
 */
import { ApiError, request } from './procurementApi';

/** localStorage key of the screens -> settings key of the API. */
export const SERVER_CONFIG_KEYS: Readonly<Record<string, string>> = {
  ops_procurement_demand_reasons_v2: 'demand-reasons',
  ops_procurement_policy_settings: 'sla-policy',
  ops_procurement_sg_targets_v2: 'sg-targets',
  ops_procurement_sourcing_contacts: 'sourcing-contacts',
  ops_procurement_mail_templates: 'mail-templates',
  ops_procurement_lec_reviewers: 'lec-reviewers',
  ops_procurement_overdue_alerts: 'overdue-alerts',
};

export interface ConfigEntry {
  value: unknown;
  /** null: not saved on the server yet. */
  version: number | null;
  /** Who saved it last and when (ISO), as the server answered. */
  updatedBy?: string;
  updatedAt?: string;
}

interface ApiConfigList {
  items: Record<string, { value: unknown; version: number; updated_by?: string; updated_at?: string }>;
}

export const configApi = {
  list: (token: string) => request<ApiConfigList>('/api/v1/config', { token }),
  save: (token: string, key: string, version: number | null, value: unknown) =>
    request<{ version: number; updated_by?: string; updated_at?: string }>(`/api/v1/config/${encodeURIComponent(key)}`, { method: 'PUT', token, body: { version, value } }),
};

type Api = typeof configApi;

export class ConfigStore {
  private entries = new Map<string, ConfigEntry>();
  private listeners = new Set<() => void>();
  private busy = new Set<string>();
  private getToken: () => string | null = () => null;
  private active = false;
  error: string | null = null;

  constructor(private readonly api: Api = configApi) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private notify(): void {
    this.listeners.forEach((l) => l());
  }

  get isActive(): boolean {
    return this.active;
  }

  /** The server's entry of a settings key; undefined when signed out or not saved yet. */
  entry(key: string): ConfigEntry | undefined {
    return this.active ? this.entries.get(key) : undefined;
  }

  /** Read every setting; from then on changes go to the server. */
  async load(getToken: () => string | null): Promise<void> {
    this.getToken = getToken;
    const token = getToken();
    if (!token) return;
    try {
      const res = await this.api.list(token);
      this.entries = new Map(Object.entries(res.items).map(([k, v]) => [k, { value: v.value, version: v.version, updatedBy: v.updated_by, updatedAt: v.updated_at }]));
      this.active = true;
      this.error = null;
    } catch (err) {
      this.error = err instanceof ApiError ? err.detail : String(err);
    }
    this.notify();
  }

  /** Signed out: the screens use their browser copies again. */
  deactivate(): void {
    this.active = false;
    this.entries.clear();
    this.notify();
  }

  /** A new value from the screens: shown at once, saved in the background. */
  set(key: string, value: unknown): void {
    const prev = this.entries.get(key);
    this.entries.set(key, { value, version: prev?.version ?? null, updatedBy: prev?.updatedBy, updatedAt: prev?.updatedAt });
    this.notify();
    if (!this.busy.has(key)) void this.save(key);
  }

  /** Resolves once no save runs (tests). */
  async settled(): Promise<void> {
    while (this.busy.size > 0) await new Promise((r) => setTimeout(r, 0));
  }

  private async save(key: string): Promise<void> {
    this.busy.add(key);
    try {
      for (;;) {
        const sent = this.entries.get(key);
        if (!sent) break;
        const token = this.getToken();
        if (!token) throw new ApiError(401, 'SESSION_INVALID', 'Not signed in to procurement-api.');
        const saved = await this.api.save(token, key, sent.version, sent.value);
        const now = this.entries.get(key)!;
        // Only the version changes (the value on screen stays the same object). Saved again when
        // the value changed meanwhile.
        now.version = saved.version;
        now.updatedBy = saved.updated_by ?? now.updatedBy;
        now.updatedAt = saved.updated_at ?? now.updatedAt;
        if (now.value === sent.value) break;
      }
    } catch (err) {
      const text = `Setting '${key}' not saved: ${err instanceof ApiError ? err.detail : String(err)}`;
      this.busy.delete(key);
      await this.load(this.getToken);
      this.error = text;
      this.notify();
      return;
    }
    this.busy.delete(key);
  }
}

export const configStore = new ConfigStore();
