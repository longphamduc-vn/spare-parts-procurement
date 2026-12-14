import { describe, expect, it, vi } from 'vitest';
import type { RequisitionItem, ReviewEvent } from '../types';
import { ApiError } from './procurementApi';
import type { ApiRequisition } from './requisitionApi';
import { MAX_EVENTS_PER_SAVE, RequisitionSync, errorText, newEvents, type SyncApi } from './requisitionSync';

const req = (id: string, extra: Partial<RequisitionItem> = {}): RequisitionItem =>
  ({ id, code: `REQ-${id}`, title: 't', status: 'SUBMITTED', quantity: 1, ...extra }) as RequisitionItem;
const ev = (id: string): ReviewEvent =>
  ({ id, action: 'COMMENT', by: 'local', byEmployeeId: 'E1', role: 'REQUESTOR', at: 'local-time' });

/** A server that stamps review steps and counts versions. */
function fakeServer(initial: RequisitionItem[] = []) {
  const rows = new Map(initial.map((r) => [r.id, { requisition: r, version: 1 } as ApiRequisition]));
  const api: SyncApi = {
    create: vi.fn(async (items: RequisitionItem[]) => ({
      items: items.map((r) => {
        const out = { requisition: { ...r, reviewHistory: [] }, version: 1, updated_at: '', updated_by: 'u' };
        rows.set(r.id, out);
        return out;
      }),
    })),
    save: vi.fn(async (id: string, version: number, r: RequisitionItem, events: ReviewEvent[]) => {
      const row = rows.get(id)!;
      if (row.version !== version) throw new ApiError(409, 'REQUISITION_CHANGED', 'changed');
      const history = [...(row.requisition.reviewHistory ?? []), ...events.map((e) => ({ ...e, by: 'Server', at: 'server-time' }))];
      const out = { requisition: { ...r, reviewHistory: history }, version: version + 1, updated_at: '', updated_by: 'u' };
      rows.set(id, out);
      return out;
    }),
  };
  return { api, rows };
}

function setup(initial: RequisitionItem[] = []) {
  const server = fakeServer(initial);
  const saved: [RequisitionItem, RequisitionItem][] = [];
  const errors: unknown[] = [];
  const sync = new RequisitionSync(server.api, {
    onSaved: (sent, got) => saved.push([sent, got]),
    onError: (_r, e) => errors.push(e),
  });
  sync.reset(initial.map((r) => ({ requisition: r, version: 1, updated_at: '', updated_by: '' })));
  return { ...server, sync, saved, errors };
}

describe('newEvents', () => {
  it('keeps the steps the server does not have', () => {
    expect(newEvents(req('a', { reviewHistory: [ev('1'), ev('2')] }), req('a', { reviewHistory: [ev('1')] })).map((e) => e.id)).toEqual(['2']);
    expect(newEvents(req('a', { reviewHistory: [ev('1')] }), undefined)).toHaveLength(1);
  });
});

describe('RequisitionSync', () => {
  it('saves nothing for the list as read, or for a copy with the same content', async () => {
    const a = req('a');
    const { sync, api } = setup([a]);
    sync.push([a, ]);
    sync.push([{ ...a }]);
    await sync.settled();
    expect(api.save).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
  });

  it('registers a new requisition, then sends its review steps', async () => {
    const { sync, api, saved } = setup();
    const b = req('b', { reviewHistory: [ev('e1')] });
    sync.push([b]);
    await sync.settled();
    expect(api.create).toHaveBeenCalledWith([expect.not.objectContaining({ reviewHistory: expect.anything() })]);
    expect(api.save).toHaveBeenCalledWith('b', 1, expect.anything(), [ev('e1')]);
    // The server's copy, with the stamped step, replaces the local one.
    expect(saved[0][1].reviewHistory?.[0]).toMatchObject({ id: 'e1', by: 'Server', at: 'server-time' });

    // Registered without steps: no extra save.
    sync.push([b, req('c')]);
    await sync.settled();
    expect(api.create).toHaveBeenCalledTimes(2);
    expect(api.save).toHaveBeenCalledTimes(1);
  });

  it('saves a change with the version read, one save at a time, the latest last', async () => {
    const a = req('a');
    const { sync, api, rows, saved } = setup([a]);
    const a1 = { ...a, quantity: 2, reviewHistory: [ev('x')] };
    const a2 = { ...a1, quantity: 3 };
    sync.push([a1]);
    sync.push([a2]); // while the first save runs
    await sync.settled();
    expect(vi.mocked(api.save).mock.calls.map((c) => [c[1], c[2].quantity, c[3].length])).toEqual([[1, 2, 1], [2, 3, 0]]);
    expect(rows.get('a')!.version).toBe(3);
    // Only the answer to the latest change is put on screen.
    expect(saved.map(([sent]) => sent.quantity)).toEqual([3]);
  });

  it('sends many steps in batches', async () => {
    const a = req('a');
    const { sync, api, rows } = setup([a]);
    const steps = Array.from({ length: MAX_EVENTS_PER_SAVE + 5 }, (_, i) => ev(`s${i}`));
    sync.push([{ ...a, reviewHistory: steps }]);
    await sync.settled();
    expect(vi.mocked(api.save).mock.calls.map((c) => c[3].length)).toEqual([MAX_EVENTS_PER_SAVE, 5]);
    expect(rows.get('a')!.requisition.reviewHistory).toHaveLength(MAX_EVENTS_PER_SAVE + 5);
  });

  it('reports a refused save', async () => {
    const a = req('a');
    const { sync, rows, errors } = setup([a]);
    rows.get('a')!.version = 5; // someone else saved
    const changed = { ...a, quantity: 9 };
    sync.push([changed]);
    await sync.settled();
    expect(errors).toHaveLength(1);
    expect(errorText(changed, errors[0])).toContain('someone else saved it first');
  });
});
