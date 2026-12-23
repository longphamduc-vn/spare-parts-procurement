import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useAuth } from '../context/AuthContext';
import { commonItemsApi } from '../services/procurementApi';

/**
 * Items common to the processes of the user's department (docs/plans/permissions-plan.md, step 6).
 * One copy for the whole app, loaded once per signed-in user; the department's LEC marks them.
 */
let codes: ReadonlySet<string> = new Set();
let loadedFor: string | null = null;
const listeners = new Set<() => void>();

const publish = (next: ReadonlySet<string>) => {
  codes = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** For tests: forget the loaded list. */
export const resetCommonItems = () => {
  loadedFor = null;
  publish(new Set());
};

export function useCommonItems() {
  const { session, getToken } = useAuth();
  const current = useSyncExternalStore(subscribe, () => codes);
  const user = session?.user.employee_number ?? null;
  const canMark = !!session?.permissions?.['item.common.mark'];

  useEffect(() => {
    const token = getToken();
    if (!user || !token || loadedFor === user) return;
    loadedFor = user;
    commonItemsApi
      .list(token)
      .then((res) => publish(new Set(res.items.map((i) => i.item_code))))
      .catch(() => {
        loadedFor = null;
      });
  }, [user, getToken]);

  /** Mark or unmark ``code``; throws the API's error. */
  const setCommon = useCallback(
    async (code: string, common: boolean) => {
      const token = getToken();
      if (!token) return;
      const key = code.trim().toUpperCase();
      if (common) await commonItemsApi.mark(token, key);
      else await commonItemsApi.unmark(token, key);
      const next = new Set(codes);
      if (common) next.add(key);
      else next.delete(key);
      publish(next);
    },
    [getToken],
  );

  return { isCommon: (code: string) => current.has(code.trim().toUpperCase()), canMark, setCommon };
}
