import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePoProgress } from './usePoProgress';
import type { RequisitionItem } from '../types/requisition';

const fetchPoProgress = vi.fn();
vi.mock('../services/emsClient', () => ({ fetchPoProgress: (...args: unknown[]) => fetchPoProgress(...args) }));

const req = (id: string, itemCode?: string) => ({ id, itemCode, emsPrvNo: `PRV-${id}` }) as unknown as RequisitionItem;

describe('usePoProgress', () => {
  afterEach(() => vi.clearAllMocks());

  it('keeps each read per requisition, with the error when EMS fails', async () => {
    fetchPoProgress.mockImplementation(async (code: string) => {
      if (code === 'QBAD') throw new Error('EMS down');
      return { code };
    });
    const { result } = renderHook(() => usePoProgress());
    await act(() => result.current.refreshAll([req('a', 'QA1'), req('b', 'QBAD')]));
    expect(result.current.ems.a).toEqual({ loading: false, data: { code: 'QA1' } });
    expect(result.current.ems.b).toEqual({ loading: false, error: 'EMS down' });
    expect(fetchPoProgress).toHaveBeenCalledWith('QA1', 'PRV-a');
    expect(result.current.isRefreshingEms).toBe(false);
  });

  it('does not read a requisition without a code, nor one already being read', async () => {
    let release: () => void = () => undefined;
    fetchPoProgress.mockImplementation(() => new Promise((resolve) => { release = () => resolve({}); }));
    const { result } = renderHook(() => usePoProgress());
    await act(async () => {
      void result.current.loadEms(req('a', 'QA1'));
      void result.current.loadEms(req('a', 'QA1'));
      void result.current.loadEms(req('n'));
    });
    expect(fetchPoProgress).toHaveBeenCalledTimes(1);
    await act(async () => release());
  });
});
