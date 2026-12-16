import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { poLine } from '../test/poLine';

const getToken = () => 'token';
const api = vi.hoisted(() => ({ progress: vi.fn() }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ getToken }) }));
vi.mock('../services/emsPoApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/emsPoApi')>()),
  emsPoApi: api,
}));

import { usePoProgress } from './usePoProgress';

const found = (id: string) => ({ requisition_id: id, line: poLine(), allocated_qty: 1, shared_with: 1, suggestions: [] });

describe('usePoProgress', () => {
  it('reads many requisitions in one call; one the server leaves out has no line', async () => {
    api.progress.mockResolvedValue({ items: [found('a')] });
    const { result } = renderHook(() => usePoProgress());
    await act(() => result.current.refreshAll(['a', 'b']));
    expect(api.progress).toHaveBeenCalledTimes(1);
    expect(api.progress).toHaveBeenCalledWith('token', ['a', 'b']);
    expect(result.current.ems.a.data?.line?.wo_no).toBe('WO-0001');
    expect(result.current.ems.b).toEqual({ loading: false, data: null });
    expect(result.current.isRefreshingEms).toBe(false);
  });

  it('does not ask again for a requisition being read, and keeps a failure per row', async () => {
    let release: (v: unknown) => void = () => undefined;
    api.progress.mockReset().mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const { result } = renderHook(() => usePoProgress());
    await act(async () => {
      void result.current.loadEms('a');
      void result.current.loadEms('a');
    });
    expect(api.progress).toHaveBeenCalledTimes(1);
    await act(async () => release({ items: [] }));
    api.progress.mockRejectedValueOnce(new Error('down'));
    await act(() => result.current.loadEms('a'));
    expect(result.current.ems.a.error).toEqual(new Error('down'));
  });
});
