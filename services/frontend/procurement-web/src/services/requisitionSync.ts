/**
 * Keeps procurement-api up to date with the requisitions the screens change in memory
 * (docs/sso-simulation-and-api-data-plan.md, step 4, part 3).
 *
 * The screens keep changing the list synchronously (review rules in utils/review.ts); after each
 * change the provider calls `push(list)`. A requisition whose object differs from the copy last
 * read from the server is saved: registered when the server does not know it, else saved with
 * the `version` it was read at and the review steps the server does not have yet. Saves of one
 * requisition never overlap; a change made meanwhile is saved after. The server's answer (review
 * steps stamped with who and when) replaces the local copy unless it changed again meanwhile.
 *
 * A refused save (someone else saved first, no right, ...) is reported through `onError`; the
 * provider then reads the list again, so the screen shows what the server keeps.
 */
import type { RequisitionItem, ReviewEvent } from '../types';
import { ApiError } from './procurementApi';
import type { ApiRequisition } from './requisitionApi';

export interface SyncApi {
  create: (requisitions: RequisitionItem[]) => Promise<{ items: ApiRequisition[] }>;
  save: (id: string, version: number, requisition: RequisitionItem, events: ReviewEvent[]) => Promise<ApiRequisition>;
}

export interface SyncCallbacks {
  /** The server's copy of a requisition, to put in place of `sent` if the list still holds it. */
  onSaved: (sent: RequisitionItem, saved: RequisitionItem) => void;
  onError: (requisition: RequisitionItem, error: unknown) => void;
}

/** The API takes at most this many review steps per save. */
export const MAX_EVENTS_PER_SAVE = 20;

/** Review steps of `local` the server does not have (by id). */
export function newEvents(local: RequisitionItem, server: RequisitionItem | undefined): ReviewEvent[] {
  const known = new Set((server?.reviewHistory ?? []).map((e) => e.id));
  return (local.reviewHistory ?? []).filter((e) => !known.has(e.id));
}

function withoutHistory(r: RequisitionItem): RequisitionItem {
  const { reviewHistory: _history, ...rest } = r;
  void _history;
  return rest;
}

/** Same document and no review step the server lacks. */
export function sameAsServer(local: RequisitionItem, server: RequisitionItem): boolean {
  return newEvents(local, server).length === 0
    && stable(withoutHistory(local)) === stable(withoutHistory(server));
}

/** JSON with object keys sorted, and without undefined members (as the server keeps it). */
function stable(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v);
}

export function errorText(requisition: RequisitionItem, error: unknown): string {
  const label = requisition.code || requisition.id;
  if (error instanceof ApiError) {
    if (error.code === 'REQUISITION_CHANGED') return `${label}: someone else saved it first; reloaded from the server.`;
    return `${label} was not saved: ${error.detail}`;
  }
  return `${label} was not saved: ${String(error)}`;
}

export class RequisitionSync {
  /** Copy last read from (or saved to) the server, and its version. */
  private readonly server = new Map<string, { req: RequisitionItem; version: number }>();
  private readonly busy = new Set<string>();
  private latest = new Map<string, RequisitionItem>();
  private readonly idle: (() => void)[] = [];

  constructor(private readonly api: SyncApi, private readonly cb: SyncCallbacks) {}

  /** The list as read from the server: nothing to save. */
  reset(rows: ApiRequisition[]): void {
    this.server.clear();
    for (const r of rows) this.server.set(r.requisition.id, { req: r.requisition, version: r.version });
    this.latest = new Map(rows.map((r) => [r.requisition.id, r.requisition]));
  }

  /** Save what changed in `list` since the server's copy. */
  push(list: RequisitionItem[]): void {
    this.latest = new Map(list.map((r) => [r.id, r]));
    for (const r of list) {
      if (this.server.get(r.id)?.req !== r && !this.busy.has(r.id)) void this.save(r.id);
    }
  }

  /** True while a save runs. */
  get pending(): boolean {
    return this.busy.size > 0;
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
        if (!local || known?.req === local) break;
        if (known && sameAsServer(local, known.req)) {
          // A new object with the same content: nothing to save.
          this.server.set(id, { ...known, req: local });
          break;
        }
        try {
          const saved = await this.send(local, known);
          this.server.set(id, { req: saved.requisition, version: saved.version });
          if (this.latest.get(id) === local) {
            this.latest.set(id, saved.requisition);
            this.cb.onSaved(local, saved.requisition);
          }
        } catch (error) {
          this.cb.onError(local, error);
          break;
        }
      }
    } finally {
      this.busy.delete(id);
      if (this.busy.size === 0) this.idle.splice(0).forEach((done) => done());
    }
  }

  private async send(local: RequisitionItem, known: { req: RequisitionItem; version: number } | undefined): Promise<ApiRequisition> {
    let current = known;
    if (!current) {
      const [created] = (await this.api.create([withoutHistory(local)])).items;
      current = { req: created.requisition, version: created.version };
      this.server.set(local.id, current);
      if (newEvents(local, current.req).length === 0) return created;
    }
    const events = newEvents(local, current.req);
    let saved: ApiRequisition | null = null;
    // The document goes with the last batch of steps (or alone).
    do {
      const batch = events.splice(0, MAX_EVENTS_PER_SAVE);
      saved = await this.api.save(local.id, current.version, withoutHistory(local), batch);
      current = { req: saved.requisition, version: saved.version };
      this.server.set(local.id, current);
    } while (events.length > 0);
    return saved;
  }
}
