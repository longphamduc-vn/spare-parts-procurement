import { useCallback, useEffect, useState, type DependencyList, type Dispatch, type SetStateAction } from 'react';
import { ApiError } from '../services/procurementApi';

export interface LoadState<T> {
  data: T | null;
  loading: boolean;
  /** The failure's text ('' when the last load succeeded). */
  error: string;
}

export interface LoadOptions {
  /** Keep the previous answer on screen while the next one loads (default: clear it). */
  keepData?: boolean;
}

export function loadErrorText(err: unknown): string {
  if (err instanceof ApiError) return err.detail;
  return err instanceof Error ? err.message : String(err);
}

/**
 * Runs `load` whenever `deps` change and keeps only the latest run's answer: a slower earlier
 * answer arriving late is dropped. `load` null means there is nothing to load (signed out, no
 * codes): the state goes back to empty. The failure is returned, never swallowed.
 */
export function useLoad<T>(
  load: (() => Promise<T>) | null,
  deps: DependencyList,
  { keepData = false }: LoadOptions = {},
): LoadState<T> & { setData: Dispatch<SetStateAction<T | null>> } {
  const [state, setState] = useState<LoadState<T>>({ data: null, loading: false, error: '' });
  const active = load !== null;

  useEffect(() => {
    if (!load) {
      setState({ data: null, loading: false, error: '' });
      return undefined;
    }
    let alive = true;
    setState((s) => ({ data: keepData ? s.data : null, loading: true, error: '' }));
    load().then(
      (data) => {
        if (alive) setState({ data, loading: false, error: '' });
      },
      (err: unknown) => {
        if (alive) setState((s) => ({ ...s, loading: false, error: loadErrorText(err) }));
      },
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller lists what `load` reads; `load` itself is a new function each render
  }, [active, keepData, ...deps]);

  const setData = useCallback<Dispatch<SetStateAction<T | null>>>(
    (update) =>
      setState((s) => ({ ...s, data: typeof update === 'function' ? (update as (prev: T | null) => T | null)(s.data) : update })),
    [],
  );
  return { ...state, setData };
}
