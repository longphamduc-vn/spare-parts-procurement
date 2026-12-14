/**
 * Replenishment data on procurement-api (docs/sso-simulation-and-api-data-plan.md, step 5):
 * rules, substitute groups, the user's purchase prep lines (documents with a `version`), and the
 * custom names and lead times per Q-code.
 *
 * The screens change the lists in memory; after each change the provider calls `push`. A document
 * that differs from the copy last read from (or saved to) the server is saved: created when the
 * server does not have it, else saved with the version it was read at; a document gone from the
 * list is deleted. One save per document at a time; a change made meanwhile is saved after.
 * A refused save is reported through `onError`; the provider then reads everything again.
 */
import { request } from './procurementApi';

export type DocKind = 'rules' | 'substitute-groups' | 'prep-lines';

export interface ApiDoc<T> {
  document: T;
  version: number;
  updated_at: string;
  updated_by: string;
}

export interface ItemNotes {
  custom_names: Record<string, string>;
  lead_times: Record<string, number>;
}

const docPath = (kind: DocKind, id?: string) =>
  `/api/v1/replenishment/${kind}${id === undefined ? '' : `/${encodeURIComponent(id)}`}`;

export const replenishmentApi = {
  list: <T>(token: string, kind: DocKind, signal?: AbortSignal) =>
    request<{ items: ApiDoc<T>[] }>(docPath(kind), { token, signal }),
  /** Create (`version` null) or save the copy read at `version`. */
  save: <T>(token: string, kind: DocKind, id: string, version: number | null, document: T) =>
    request<ApiDoc<T>>(docPath(kind, id), { method: 'PUT', token, body: { version, document } }),
  remove: (token: string, kind: DocKind, id: string, version: number) =>
    request<void>(`${docPath(kind, id)}?version=${version}`, { method: 'DELETE', token }),
  notes: (token: string, signal?: AbortSignal) => request<ItemNotes>('/api/v1/item-notes', { token, signal }),
  saveNote: (token: string, code: string, note: { custom_name?: string; lead_time_days?: number }) =>
    request<unknown>(`/api/v1/item-notes/${encodeURIComponent(code)}`, { method: 'PUT', token, body: note }),
};

/** JSON with object keys sorted, and without undefined members (as the server keeps it). */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v);
}

export interface DocSyncApi<T> {
  save: (id: string, version: number | null, doc: T) => Promise<ApiDoc<T>>;
  remove: (id: string, version: number) => Promise<void>;
}

/** Keeps one kind of documents saved (see the top of this file). */
export class DocSync<T extends { id: string }> {
  private readonly server = new Map<string, { doc: T; version: number }>();
  private latest = new Map<string, T>();
  private readonly busy = new Set<string>();
  private readonly idle: (() => void)[] = [];

  constructor(private readonly api: DocSyncApi<T>, private readonly onError: (id: string, error: unknown) => void) {}

  /** The list as read from the server: nothing to save. */
  reset(rows: ApiDoc<T>[]): void {
    this.server.clear();
    for (const r of rows) this.server.set(r.document.id, { doc: r.document, version: r.version });
    this.latest = new Map(rows.map((r) => [r.document.id, r.document]));
  }

  push(list: T[]): void {
    this.latest = new Map(list.map((d) => [d.id, d]));
    for (const id of new Set([...this.server.keys(), ...this.latest.keys()])) {
      if (!this.busy.has(id) && this.server.get(id)?.doc !== this.latest.get(id)) void this.save(id);
    }
  }

  /** Resolves once no save runs (tests). */
  settled(): Promise<void> {
    return this.busy.size === 0 ? Promise.resolve() : new Promise((done) => this.idle.push(done));
  }

  private async save(id: string): Promise<void> {
    this.busy.add(id);
    try {
      for (;;) {
        const local = this.latest.get(id);
        const known = this.server.get(id);
        if (local === known?.doc) break;
        if (!local) {
          await this.api.remove(id, known!.version);
          this.server.delete(id);
        } else if (known && stableJson(local) === stableJson(known.doc)) {
          this.server.set(id, { ...known, doc: local });
        } else {
          const saved = await this.api.save(id, known ? known.version : null, local);
          this.server.set(id, { doc: local, version: saved.version });
        }
      }
    } catch (error) {
      this.onError(id, error);
    } finally {
      this.busy.delete(id);
      if (this.busy.size === 0) this.idle.splice(0).forEach((done) => done());
    }
  }
}

export interface NoteSyncApi {
  save: (code: string, note: { custom_name?: string; lead_time_days?: number }) => Promise<unknown>;
}

/** Keeps the custom names and lead times saved, one change at a time. */
export class NoteSync {
  private names: Record<string, string> = {};
  private leads: Record<string, number> = {};
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly api: NoteSyncApi, private readonly onError: (code: string, error: unknown) => void) {}

  reset(notes: ItemNotes): void {
    this.names = { ...notes.custom_names };
    this.leads = { ...notes.lead_times };
  }

  push(names: Record<string, string>, leads: Record<string, number>): void {
    for (const code of new Set([...Object.keys(this.names), ...Object.keys(names), ...Object.keys(this.leads), ...Object.keys(leads)])) {
      const note: { custom_name?: string; lead_time_days?: number } = {};
      if ((names[code] ?? '') !== (this.names[code] ?? '')) note.custom_name = names[code] ?? '';
      if ((leads[code] ?? 0) !== (this.leads[code] ?? 0)) note.lead_time_days = Math.max(0, Math.round(leads[code] ?? 0));
      if (Object.keys(note).length === 0) continue;
      // Taken as saved now, so the next push does not send it again.
      if (note.custom_name !== undefined) this.names[code] = note.custom_name;
      if (note.lead_time_days !== undefined) this.leads[code] = note.lead_time_days;
      this.chain = this.chain.then(() => this.api.save(code, note).then(() => undefined, (e) => this.onError(code, e)));
    }
  }

  settled(): Promise<void> {
    return this.chain;
  }
}
