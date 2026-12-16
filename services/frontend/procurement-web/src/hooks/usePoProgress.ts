import { useCallback, useRef, useState } from 'react';
import type { EmsState } from '../components/progress/StageIcon';
import { SIGNED_OUT } from '../components/poTracking/poErrors';
import { useAuth } from '../context/AuthContext';
import { emsPoApi, MAX_PROGRESS_IDS, type EmsPoLine, type RequisitionPo } from '../services/emsPoApi';

const chunks = (ids: string[]) =>
  Array.from({ length: Math.ceil(ids.length / MAX_PROGRESS_IDS) }, (_, i) => ids.slice(i * MAX_PROGRESS_IDS, (i + 1) * MAX_PROGRESS_IDS));

const withState = (prev: Record<string, EmsState>, ids: string[], state: (id: string) => EmsState) => ({
  ...prev,
  ...Object.fromEntries(ids.map((id) => [id, state(id)])),
});

/**
 * The PO line of each requisition, from procurement-api's stored EMS lines (no EMS call):
 * many in one call, an id already being read is not asked again.
 */
export function usePoProgress() {
  const { getToken } = useAuth();
  const [ems, setEms] = useState<Record<string, EmsState>>({});
  const [isRefreshingEms, setIsRefreshingEms] = useState(false);
  const inFlight = useRef(new Set<string>());
  // Ids asked once: `loadMissing` skips them (a refresh asks again).
  const asked = useRef(new Set<string>());

  const load = useCallback(async (requisitionIds: string[]) => {
    const ids = requisitionIds.filter((id) => !inFlight.current.has(id));
    if (!ids.length) return;
    const token = getToken();
    if (!token) {
      setEms((prev) => withState(prev, ids, () => ({ loading: false, error: SIGNED_OUT })));
      return;
    }
    ids.forEach((id) => {
      inFlight.current.add(id);
      asked.current.add(id);
    });
    setEms((prev) => withState(prev, ids, (id) => ({ ...prev[id], loading: true, error: undefined })));
    for (const part of chunks(ids)) {
      try {
        const { items } = await emsPoApi.progress(token, part);
        const found = new Map<string, RequisitionPo>(items.map((p) => [p.requisition_id, p]));
        setEms((prev) => withState(prev, part, (id) => ({ loading: false, data: found.get(id) ?? null })));
      } catch (err) {
        setEms((prev) => withState(prev, part, () => ({ loading: false, error: err })));
      } finally {
        part.forEach((id) => inFlight.current.delete(id));
      }
    }
  }, [getToken]);

  const loadEms = useCallback((requisitionId: string) => load([requisitionId]), [load]);

  const refreshAll = useCallback(async (requisitionIds: string[]) => {
    if (requisitionIds.length === 0) return;
    setIsRefreshingEms(true);
    try {
      await load(requisitionIds);
    } finally {
      setIsRefreshingEms(false);
    }
  }, [load]);

  /** Rows shown for the first time. */
  const loadMissing = useCallback((requisitionIds: string[]) => load(requisitionIds.filter((id) => !asked.current.has(id))), [load]);

  /** LEC linked a suggested line: shown at once; its share of the receipt comes with the next read. */
  const showLinked = useCallback((requisitionId: string, line: EmsPoLine) => {
    setEms((prev) => ({
      ...prev,
      [requisitionId]: { loading: false, data: { requisition_id: requisitionId, line, allocated_qty: null, shared_with: 1, suggestions: [] } },
    }));
  }, []);

  return { ems, loadEms, loadMissing, refreshAll, showLinked, isRefreshingEms };
}
