import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../services/procurementApi';
import { useLoad } from './useLoad';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useLoad', () => {
  it('loads, then returns the data', async () => {
    const { result } = renderHook(() => useLoad(() => Promise.resolve([1, 2]), []));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.data).toEqual([1, 2]));
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBe('');
  });

  it('returns the failure text instead of hiding it', async () => {
    const { result } = renderHook(() => useLoad(() => Promise.reject(new ApiError(500, 'ERR', 'EMS down')), []));
    await waitFor(() => expect(result.current.error).toBe('EMS down'));
    expect(result.current.data).toBeNull();
  });

  it('drops a slower answer of an earlier run', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const { result, rerender } = renderHook(({ run }) => useLoad(() => (run === 1 ? first.promise : second.promise), [run]), {
      initialProps: { run: 1 },
    });
    rerender({ run: 2 });
    await act(async () => {
      second.resolve('new');
      await second.promise;
    });
    await act(async () => {
      first.resolve('old');
      await first.promise;
    });
    expect(result.current.data).toBe('new');
  });

  it('is empty when there is nothing to load', () => {
    const { result } = renderHook(() => useLoad<string>(null, []));
    expect(result.current).toMatchObject({ data: null, loading: false, error: '' });
  });

  it('keeps the previous answer while reloading when asked', async () => {
    const next = deferred<string>();
    const { result, rerender } = renderHook(
      ({ run }) => useLoad(() => (run === 1 ? Promise.resolve('a') : next.promise), [run], { keepData: true }),
      { initialProps: { run: 1 } },
    );
    await waitFor(() => expect(result.current.data).toBe('a'));
    rerender({ run: 2 });
    expect(result.current).toMatchObject({ data: 'a', loading: true });
  });

  it('lets the caller edit the loaded data', async () => {
    const { result } = renderHook(() => useLoad(() => Promise.resolve([1]), []));
    await waitFor(() => expect(result.current.data).toEqual([1]));
    act(() => result.current.setData((prev) => [...(prev ?? []), 2]));
    expect(result.current.data).toEqual([1, 2]);
  });
});
