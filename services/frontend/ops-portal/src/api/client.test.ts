import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOCKS_ENABLED, opsClient } from './client';

// Failed reads are logged on purpose: keep the test output quiet, and let tests read the calls.
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('opsClient without demo mocks', () => {
  it('mocks are disabled by default', () => {
    expect(MOCKS_ENABLED).toBe(false);
  });

  it('reports the engine as unreachable instead of faking a healthy status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    expect(await opsClient.getHealth()).toEqual({ status: 'unreachable' });
  });

  it('returns empty data rather than demo data when the API is down', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    expect(await opsClient.listWorkflows()).toEqual([]);
    expect((await opsClient.listRuns()).items).toEqual([]);
    expect(await opsClient.getRun('run_01H9A8Z12')).toBeNull();
  });

  it('logs a failed or refused read instead of hiding it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 503 })));
    expect(await opsClient.listDatabaseTables()).toEqual([]);
    expect(warn).toHaveBeenCalledWith('GET /api/v1/database/tables answered HTTP 503');
  });

  it('surfaces RFC 7807 problem details on errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: 'Run is not waiting for approval' }), { status: 409 }),
      ),
    );
    await expect(opsClient.decideApproval('r1', 'gate', 'approve', '')).rejects.toThrow(
      'Run is not waiting for approval',
    );
  });

  it('posts approval decisions to the engine', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);
    await opsClient.decideApproval('run_1', 'gate', 'reject', 'too expensive');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/runs/run_1/approvals/gate');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ decision: 'reject', comment: 'too expensive' });
  });
});
