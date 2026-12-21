import { useCallback, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useMasterData } from '../../context/MasterDataContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useLoad } from '../../hooks/useLoad';
import { usePermissions } from '../../hooks/usePermissions';

/**
 * EBOM data read with the session's token whenever `key` changes or `reload` is called; signed out,
 * nothing. After a save the answer on screen stays until the new one comes; for another key it is
 * never shown (no frame of process PA's rows under PB).
 */
export function useEbomQuery<T>(load: ((token: string) => Promise<T>) | null, key: string) {
  const { getToken } = useAuth();
  const token = getToken();
  const [round, setRound] = useState(0);
  const state = useLoad(
    load && token ? async () => ({ key, data: await load(token) }) : null,
    [token, key, round],
    { keepData: true },
  );
  const reload = useCallback(() => setRound((r) => r + 1), []);
  const data = state.data?.key === key ? state.data.data : null;
  return { data, loading: state.loading, error: state.error, reload };
}

/** The token of the session, for a save; null signed out. */
export function useEbomToken(): () => string | null {
  return useAuth().getToken;
}

/**
 * The process the EBOM screen shows: the one in its address when it exists, else the user's
 * current process, else the first active one.
 */
export function useEbomProcess(fromUrl: string | null): string {
  const { processes } = useMasterData();
  const { currentProcess } = useProcurement();
  const known = (code: string | null | undefined) => !!code && processes.some((p) => p.code === code);
  if (known(fromUrl)) return fromUrl as string;
  if (known(currentProcess)) return currentProcess;
  return processes.find((p) => p.active)?.code ?? '';
}

export interface EbomRights {
  /** Process codes, rows and required types of the process shown. */
  rows: boolean;
  /** Part groups and item models (every process). */
  parts: boolean;
  substitutes: boolean;
  /** Why `rows` is false, for the disabled actions. */
  rowsWhy: string;
}

/** What the user may change on the EBOM of `process` (ebom.edit is limited to their own process). */
export function useEbomRights(process: string): EbomRights {
  const can = usePermissions();
  const { session } = useAuth();
  const { t } = useLanguage();
  const scope = session?.permissions?.['ebom.edit'];
  const own = session?.position?.process ?? '';
  const inScope = scope === 'ALL' || (!!process && own === process);
  const rows = can.editEbom && inScope;
  const rowsWhy = rows ? '' : can.editEbom ? t('ebom.rights.otherProcess', { process: own || '—' }) : t('ebom.rights.none');
  return { rows, parts: can.editParts, substitutes: can.editSubstituteGroups, rowsWhy };
}
