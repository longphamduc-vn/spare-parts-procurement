import { afterEach, describe, expect, it, vi } from 'vitest';
import { listAllRequisitions, listQuery } from './requisitionApi';

function page(ids: string[], total: number) {
  return {
    items: ids.map((id) => ({ requisition: { id }, version: 1, updated_at: '2026-12-11T00:00:00Z', updated_by: 'x' })),
    total,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('requisitionApi', () => {
  it('builds the list query', () => {
    const q = new URLSearchParams(listQuery({ status: ['SUBMITTED', 'APPROVED'], team: 'T1', requestor: '' }, 10, 20));
    expect(q.getAll('status')).toEqual(['SUBMITTED', 'APPROVED']);
    expect(q.get('team')).toBe('T1');
    expect(q.has('requestor')).toBe(false);
    expect([q.get('limit'), q.get('offset')]).toEqual(['10', '20']);
  });

  it('reads every page with the token', async () => {
    const pages = [page(['a', 'b'], 3), page(['c'], 3)];
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      new Response(JSON.stringify(pages.shift()), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const rows = await listAllRequisitions('tok');
    expect(rows.map((r) => r.requisition.id)).toEqual(['a', 'b', 'c']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('offset=2');
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('Authorization')).toBe('Bearer tok');
  });
});
