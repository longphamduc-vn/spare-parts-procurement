import { afterEach, describe, expect, it, vi } from 'vitest';
import { opsApi } from './opsApi';

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('opsApi', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('calls procurement-api with the session token, never an API key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ items: [], total: 0, limit: 10, offset: 0 }));
    vi.stubGlobal('fetch', fetchMock);
    await opsApi.runs('tok', { status: 'failed', workflow_name: '', limit: 10 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/v1\/ops\/runs\?status=failed&limit=10$/);
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok');
    expect(headers['X-API-Key']).toBeUndefined();
  });

  it('escapes the run id in the path', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ run_id: 'a b', text: '' }));
    vi.stubGlobal('fetch', fetchMock);
    await opsApi.logs('tok', 'a b');
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/v1\/ops\/runs\/a%20b\/logs$/);
  });
});
