import { useAuth } from '../context/AuthContext';
import { isSsoDataMode } from '../data/dataMode';
import { itemsApi, MAX_LOOKUP, type ItemStatus } from '../services/itemsApi';
import { useLoad } from './useLoad';

export interface StoredItemStatus {
  /** Code → last EMS status stored by procurement-api. Codes never checked are missing. */
  statusByCode: Record<string, ItemStatus>;
  loading: boolean;
  error: string;
}

/**
 * The EMS status procurement-api already holds for these codes (POST /items/check), so a screen
 * shows the same verdict as Q-Code lookup. Signed out (no SSO data) there is nothing to read.
 */
export function useStoredItemStatus(codes: readonly string[]): StoredItemStatus {
  const { session, getToken } = useAuth();
  const key = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))].sort().join(',');
  const token = session && isSsoDataMode() ? getToken() : null;
  const { data, loading, error } = useLoad(
    token && key ? () => readStatuses(token, key.split(',')) : null,
    [key, token],
    { keepData: true },
  );
  return { statusByCode: data ?? {}, loading, error };
}

async function readStatuses(token: string, list: string[]): Promise<Record<string, ItemStatus>> {
  const next: Record<string, ItemStatus> = {};
  for (let i = 0; i < list.length; i += MAX_LOOKUP) {
    const res = await itemsApi.check(token, list.slice(i, i + MAX_LOOKUP));
    res.items.forEach((it) => {
      if (it.status) next[it.item] = it.status;
    });
  }
  return next;
}
