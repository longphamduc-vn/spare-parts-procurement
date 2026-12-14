import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../components/common/Toast';
import { isSsoDataMode } from '../data/dataMode';
import type { NexacroItemInfo } from '../data/nexacroItems';
import { itemsApi, MAX_STATUS_REFRESH, type ItemStatus, type ItemStatusRefreshJob } from '../services/itemsApi';
import { toItemInfo } from '../services/qcodeSource';
import { NO_AUTO_REFRESH, nextAutoRefresh, type AutoRefreshState } from '../utils/autoRefresh';
import { qcodeStatusLabels } from '../utils/qcodeStatusLabels';
import { useViewState } from './useViewState';

/** "Refresh prices" reads the EMS detail of at most this many items, one by one. */
export const MAX_DETAIL_REFRESH = 50;

/**
 * Part lookup, signed in: the searched codes as procurement-api knows them, their EMS status, the
 * automatic batch refresh of each new search and "Refresh prices" (EMS detail item by item).
 * `onLoaded` gets the items each time the list is read again.
 */
export function useQCodeEmsData(parsedCodes: string[], onLoaded: (items: NexacroItemInfo[]) => void) {
  const { getToken } = useAuth();
  const { language } = useLanguage();
  const statusLabels = qcodeStatusLabels(language);
  const ssoMode = isSsoDataMode();
  const notify = useToast();
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  const [apiItems, setApiItems] = useViewState<NexacroItemInfo[]>('qcode:apiItems', []);
  const [apiUnknown, setApiUnknown] = useViewState<string[]>('qcode:apiUnknown', []);
  const [apiLoading, setApiLoading] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [refreshJob, setRefreshJob] = useViewState<ItemStatusRefreshJob | null>('qcode:refreshJob', null);
  const [statusByCode, setStatusByCode] = useViewState<Record<string, ItemStatus>>('qcode:statusByCode', {});
  const [refreshStarting, setRefreshStarting] = useState(false);
  // "Refresh prices": EMS detail (item-detail) read item by item; progress while it runs.
  const [detailRun, setDetailRun] = useState<{ done: number; total: number } | null>(null);
  // Codes of the current search already sent to the batch refresh. Kept across visits, so coming
  // back to the screen or reloading the same list does not read EMS again ("Refresh prices" does).
  const [autoRefreshed, setAutoRefreshed] = useViewState<AutoRefreshState>('qcode:autoRefreshed', NO_AUTO_REFRESH, { persist: true });

  // SSO mode: load pasted code list via POST /api/v1/items/check.
  useEffect(() => {
    if (!ssoMode) return;
    const token = getToken();
    if (!token) return;
    let alive = true;
    setApiLoading(true);

    const run = async () => {
      try {
        if (parsedCodes.length === 0) {
          if (alive) {
            setApiItems([]);
            setApiUnknown([]);
          }
          return;
        }
        const res = await itemsApi.check(token, parsedCodes);
        if (!alive) return;
        const mapped = res.items.map((it) => toItemInfo(it));
        const nextStatuses: Record<string, ItemStatus> = {};
        res.items.forEach((it) => { if (it.status) nextStatuses[it.item] = it.status; });
        setStatusByCode((prev) => ({ ...prev, ...nextStatuses }));
        setApiItems(mapped);
        setApiUnknown(res.not_found);
        onLoadedRef.current(mapped);
      } catch (err) {
        if (alive) {
          notify(String(err));
        }
      } finally {
        if (alive) setApiLoading(false);
      }
    };

    void run();
    return () => {
      alive = false;
    };
  }, [ssoMode, getToken, parsedCodes, reloadTick, notify, setApiItems, setApiUnknown, setStatusByCode]);

  // SSO mode: poll active price/status refresh job every 2s until done.
  useEffect(() => {
    if (!ssoMode || !refreshJob?.running) return;
    const timer = window.setInterval(() => {
      const token = getToken();
      if (!token) return;
      void itemsApi
        .statusRefresh(token, refreshJob.job_id)
        .then((st) => {
          setRefreshJob(st);
          if (!st.running) {
            setReloadTick((n) => n + 1);
            notify(`${statusLabels.refreshDone}: ${st.done}/${st.total}${st.failed ? ` (${st.failed} failed)` : ''}`);
          }
        })
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [ssoMode, refreshJob?.running, refreshJob?.job_id, getToken, notify, statusLabels.refreshDone, setRefreshJob]);

  const triggerStatusRefresh = useCallback(
    async (codes: string[]) => {
      if (!ssoMode) return;
      const token = getToken();
      if (!token) return;
      const batch = [...new Set(codes)].slice(0, MAX_STATUS_REFRESH);
      if (batch.length === 0) return;
      setRefreshStarting(true);
      try {
        const job = await itemsApi.startStatusRefresh(token, batch);
        setRefreshJob(job);
      } catch (err) {
        notify(String(err));
      } finally {
        setRefreshStarting(false);
      }
    },
    [ssoMode, getToken, notify, setRefreshJob],
  );

  // SSO mode: every search reads all it can from EMS for the codes found (stock, interlocks, PO
  // price, MOQ / lead time, in batches); the detail per item waits for "Refresh prices".
  useEffect(() => {
    if (!ssoMode || apiLoading || refreshStarting || refreshJob?.running || detailRun) return;
    const next = nextAutoRefresh(parsedCodes, apiItems.map((i) => i.item_code), autoRefreshed, MAX_STATUS_REFRESH);
    if (!next) return;
    setAutoRefreshed(next.state);
    void triggerStatusRefresh(next.codes);
  }, [ssoMode, parsedCodes, apiItems, apiLoading, refreshStarting, refreshJob?.running, detailRun, autoRefreshed, setAutoRefreshed, triggerStatusRefresh]);

  // "Refresh prices": EMS detail (exact PO price, vendor, PO quantities, Stop PO reason) one item at a time.
  const refreshDetails = useCallback(
    async (codes: string[]) => {
      const token = getToken();
      if (!ssoMode || !token) return;
      const list = [...new Set(codes)].slice(0, MAX_DETAIL_REFRESH);
      let failed = 0;
      setDetailRun({ done: 0, total: list.length });
      for (let i = 0; i < list.length; i++) {
        try {
          const res = await itemsApi.refreshDetail(token, list[i], true);
          if (res.status) setStatusByCode((prev) => ({ ...prev, [res.item]: res.status as ItemStatus }));
        } catch {
          failed++;
        }
        setDetailRun({ done: i + 1, total: list.length });
      }
      setDetailRun(null);
      setReloadTick((n) => n + 1);
      notify(`${statusLabels.refreshDone}: ${list.length - failed}/${list.length}${failed ? ` (${failed} failed)` : ''}`);
    },
    [ssoMode, getToken, notify, setStatusByCode, statusLabels.refreshDone],
  );

  return {
    apiItems, apiUnknown, apiLoading, refreshJob, statusByCode, setStatusByCode, refreshStarting, detailRun,
    triggerStatusRefresh, refreshDetails,
  };
}
