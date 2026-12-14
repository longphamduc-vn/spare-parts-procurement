import type { DependencyList } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { loadErrorText, useLoad } from '../../../hooks/useLoad';
import type { Translate } from '../../../i18n/translate';
import { ApiError } from '../../../services/procurementApi';

/** Errors of /api/v1/ops with their own text (`ops.error.<code>`); others show the server's detail. */
const OPS_ERROR_CODES = new Set([
  'OPS_CONSOLE_NOT_CONFIGURED', 'OPSFLOW_UNAVAILABLE', 'OPSFLOW_FORBIDDEN', 'OPS_NOT_FOUND',
  'PERMISSION_DENIED', 'NETWORK_ERROR',
]);

export function opsErrorText(err: unknown, t: Translate): string {
  if (err instanceof ApiError && OPS_ERROR_CODES.has(err.code)) return t(`ops.error.${err.code}`, err.detail);
  return loadErrorText(err);
}

/**
 * Loads from the ops API with the session token whenever `deps` change (a polling tick among them),
 * keeping the last answer on screen meanwhile. Signed out: nothing is loaded.
 */
export function useOpsLoad<T>(load: ((token: string) => Promise<T>) | null, deps: DependencyList) {
  const { getToken } = useAuth();
  const { t } = useLanguage();
  const token = getToken();
  const run = token && load
    ? async () => {
        try {
          return await load(token);
        } catch (err) {
          throw new Error(opsErrorText(err, t));
        }
      }
    : null;
  return useLoad(run, [token, ...deps], { keepData: true });
}
