import { useCallback, useRef, useState } from 'react';
import type { EmsState } from '../components/progress/StageIcon';
import { fetchPoProgress } from '../services/emsClient';
import type { RequisitionItem } from '../types/requisition';

/** EMS reads run at once by "Refresh". */
const CONCURRENCY = 4;

/** EMS PO progress per requisition id: read one (a row opened) or many at once; a read in flight is not repeated. */
export function usePoProgress() {
  const [ems, setEms] = useState<Record<string, EmsState>>({});
  const [isRefreshingEms, setIsRefreshingEms] = useState(false);
  const inFlight = useRef(new Set<string>());

  const loadEms = useCallback(async (req: RequisitionItem) => {
    if (!req.itemCode || inFlight.current.has(req.id)) return;
    inFlight.current.add(req.id);
    setEms((prev) => ({ ...prev, [req.id]: { ...prev[req.id], loading: true, error: undefined } }));
    try {
      const data = await fetchPoProgress(req.itemCode, req.emsPrvNo);
      setEms((prev) => ({ ...prev, [req.id]: { loading: false, data } }));
    } catch (err) {
      setEms((prev) => ({
        ...prev,
        [req.id]: { loading: false, error: err instanceof Error ? err.message : String(err) },
      }));
    } finally {
      inFlight.current.delete(req.id);
    }
  }, []);

  const refreshAll = async (rows: RequisitionItem[]) => {
    if (isRefreshingEms || rows.length === 0) return;
    setIsRefreshingEms(true);
    try {
      const queue = [...rows];
      const concurrency = Math.min(CONCURRENCY, queue.length);
      const workers = Array.from({ length: concurrency }, async () => {
        while (queue.length > 0) {
          const next = queue.shift();
          if (next) await loadEms(next);
        }
      });
      await Promise.all(workers);
    } finally {
      setIsRefreshingEms(false);
    }
  };

  return { ems, loadEms, refreshAll, isRefreshingEms };
}
