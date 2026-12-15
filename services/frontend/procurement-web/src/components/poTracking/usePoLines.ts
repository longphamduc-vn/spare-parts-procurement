import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { emsPoApi, type EmsPoLine } from '../../services/emsPoApi';
import { SIGNED_OUT } from './poErrors';
import { DEFAULT_FILTERS, PAGE_SIZE, queryOf, type PoFilters } from './poLines';

const SEARCH_WAIT_MS = 300;

type LinePage = { total: number; lines: EmsPoLine[] };

/** Reads one page for the filters, a short wait after typing; a late answer for older filters is dropped. */
function useLinePage(filters: PoFilters, offset: number, reloads: number) {
  const { getToken } = useAuth();
  const [page, setPage] = useState<LinePage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(() => {
      const token = getToken();
      if (!token) {
        setError(SIGNED_OUT);
        return;
      }
      setLoading(true);
      emsPoApi.lines(token, queryOf(filters, offset)).then(
        (res) => {
          if (!alive) return;
          setPage(res);
          setError(null);
        },
        (err) => alive && setError(err),
      ).finally(() => alive && setLoading(false));
    }, SEARCH_WAIT_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [filters, offset, reloads, getToken]);

  return { page, setPage, loading, error };
}

/** One page of the stored EMS PO lines; the server filters and pages (the lines are too many for the browser). */
export function usePoLines() {
  const [filters, setFiltersState] = useState<PoFilters>(DEFAULT_FILTERS);
  const [offset, setOffset] = useState(0);
  const [reloads, setReloads] = useState(0);
  const { page, setPage, loading, error } = useLinePage(filters, offset, reloads);

  /** New filters start again at the first page. */
  const setFilters = useCallback((next: Partial<PoFilters>) => {
    setFiltersState((prev) => ({ ...prev, ...next }));
    setOffset(0);
  }, []);

  /** A line changed on the server (correction, set aside): show it without reading the page again. */
  const replaceLine = useCallback((line: EmsPoLine) => {
    setPage((prev) => (prev ? { ...prev, lines: prev.lines.map((l) => (l.wo_no === line.wo_no ? line : l)) } : prev));
  }, [setPage]);

  const total = page?.total ?? 0;
  return {
    filters,
    setFilters,
    reset: () => setFilters(DEFAULT_FILTERS),
    page,
    loading,
    error,
    reload: () => setReloads((n) => n + 1),
    replaceLine,
    offset,
    pageSize: PAGE_SIZE,
    canPrev: offset > 0,
    canNext: offset + PAGE_SIZE < total,
    prev: () => setOffset((o) => Math.max(0, o - PAGE_SIZE)),
    next: () => setOffset((o) => o + PAGE_SIZE),
  };
}

export type PoLines = ReturnType<typeof usePoLines>;
