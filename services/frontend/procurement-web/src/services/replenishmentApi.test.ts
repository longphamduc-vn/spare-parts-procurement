import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './procurementApi';
import { DocSync, NoteSync, stableJson, type ApiDoc, type DocSyncApi } from './replenishmentApi';

type Doc = { id: string; qty: number; note?: string };
const row = (doc: Doc, version = 1): ApiDoc<Doc> => ({ document: doc, version, updated_at: '', updated_by: '' });

function setup(initial: Doc[] = []) {
  const versions = new Map(initial.map((d) => [d.id, 1]));
  const api: DocSyncApi<Doc> = {
    save: vi.fn(async (id: string, version: number | null, doc: Doc) => {
      const v = versions.get(id);
      if ((v ?? null) !== version) throw new ApiError(409, 'REPLENISHMENT_CHANGED', 'changed');
      versions.set(id, (v ?? 0) + 1);
      return row(doc, (v ?? 0) + 1);
    }),
    remove: vi.fn(async (id: string, version: number) => {
      if (versions.get(id) !== version) throw new ApiError(409, 'REPLENISHMENT_CHANGED', 'changed');
      versions.delete(id);
    }),
  };
  const errors: string[] = [];
  const sync = new DocSync<Doc>(api, (id) => errors.push(id));
  sync.reset(initial.map((d) => row(d)));
  return { api, sync, versions, errors };
}

describe('DocSync', () => {
  it('creates, saves with the version, and deletes', async () => {
    const a = { id: 'a', qty: 1 };
    const { api, sync, versions } = setup([a]);
    sync.push([a]);
    await sync.settled();
    expect(api.save).not.toHaveBeenCalled();

    const a2 = { ...a, qty: 2 };
    const b = { id: 'b', qty: 5 };
    sync.push([a2, b]);
    sync.push([{ ...a2, qty: 3 }, b]); // while saving
    await sync.settled();
    expect(vi.mocked(api.save).mock.calls.map((c) => [c[0], c[1], c[2].qty])).toEqual([['a', 1, 2], ['b', null, 5], ['a', 2, 3]]);
    expect(versions.get('a')).toBe(3);

    sync.push([b]);
    await sync.settled();
    expect(api.remove).toHaveBeenCalledWith('a', 3);
    // A copy with the same content (keys in another order) is not saved again.
    sync.push([{ qty: 5, id: 'b' }]);
    await sync.settled();
    expect(api.save).toHaveBeenCalledTimes(3);
  });

  it('reports a refused save', async () => {
    const a = { id: 'a', qty: 1 };
    const { sync, versions, errors } = setup([a]);
    versions.set('a', 7);
    sync.push([{ ...a, qty: 2 }]);
    await sync.settled();
    expect(errors).toEqual(['a']);
  });

  it('compares documents without key order or undefined members', () => {
    expect(stableJson({ b: 1, a: { d: 1, c: undefined } })).toBe(stableJson({ a: { d: 1 }, b: 1 }));
  });
});

describe('NoteSync', () => {
  it('sends only what changed, clearing what was removed', async () => {
    const save = vi.fn(async () => ({}));
    const sync = new NoteSync({ save }, () => {});
    sync.reset({ custom_names: { Q1: 'Old' }, lead_times: { Q1: 10 } });
    sync.push({ Q1: 'Old' }, { Q1: 10 });
    sync.push({ Q1: 'New', Q2: 'Two' }, { Q1: 10, Q3: 4.6 });
    sync.push({ Q2: 'Two' }, { Q3: 5 });
    await sync.settled();
    expect(save.mock.calls).toEqual([
      ['Q1', { custom_name: 'New' }],
      ['Q2', { custom_name: 'Two' }],
      ['Q3', { lead_time_days: 5 }],
      ['Q1', { custom_name: '', lead_time_days: 0 }],
    ]);
  });
});
