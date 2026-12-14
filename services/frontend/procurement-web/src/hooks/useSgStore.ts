import { useCallback, useMemo, type Dispatch, type SetStateAction } from 'react';
import { usePersistentState } from './usePersistentState';
import { offlineData } from '../data/offlineData';
import { SG_STORE_KEY, fillBpDefaults, parseBpTable, type SgStore } from '../utils/sgTarget';
import { BP_TABLE } from '../data/sgBp';
import { useProcurement } from '../context/ProcurementContext';

/** SG targets of `offline` for every month and team the store lacks; what is stored is kept. */
function withOffline(store: SgStore): SgStore {
  const out: SgStore = { ...store };
  for (const [month, teams] of Object.entries(offlineData().sg()))
    for (const [team, m] of Object.entries(teams)) if (!out[month]?.[team]) out[month] = { ...out[month], [team]: m };
  return out;
}

/** The SG targets (Settings, appraisal preparation, leader review); signed out, with the offline ones (tests). */
export function useSgStore(): [SgStore, Dispatch<SetStateAction<SgStore>>] {
  const [raw, setRaw] = usePersistentState<SgStore>(SG_STORE_KEY, {});
  // The confirmed BP fills every month a team has no department target for (teams matched by name).
  const { teamsList } = useProcurement();
  const bp = useMemo(() => parseBpTable(BP_TABLE, teamsList).targets, [teamsList]);
  const withDefaults = useCallback((s: SgStore) => fillBpDefaults(withOffline(s), bp), [bp]);
  const store = useMemo(() => withDefaults(raw), [raw, withDefaults]);
  const setStore = useCallback<Dispatch<SetStateAction<SgStore>>>(
    (v) => setRaw((prev) => (typeof v === 'function' ? v(withDefaults(prev)) : v)),
    [setRaw, withDefaults],
  );
  return [store, setStore];
}
