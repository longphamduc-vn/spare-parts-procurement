import { useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { ApiError, personnelApi } from '../../../services/procurementApi';
import { useToast } from '../../common/Toast';

/**
 * "Refresh from EMS" for the people already in the list: procurement-api re-reads each one in the
 * EMS employee directory. Offered as the old People screen did: to editors, signed in, with the
 * list kept on the server (`refresh` is undefined otherwise).
 */
export function usePeopleEmsRefresh(canEdit: boolean) {
  const { t } = useLanguage();
  const notify = useToast();
  const { session, getToken } = useAuth();
  const { personnelSource, reloadPersonnel } = useProcurement();
  const [busy, setBusy] = useState(false);

  const run = async () => {
    const token = getToken();
    if (!token) return;
    setBusy(true);
    try {
      const res = await personnelApi.emsRefresh(token);
      await reloadPersonnel();
      notify(
        t('people.refreshed', {
          when: res.directory_synced_at ? new Date(res.directory_synced_at).toLocaleString() : '—',
          updated: res.updated.length,
          missing: res.not_found.length ? res.not_found.join(', ') : 0,
          departments: res.departments.join(', ') || '—',
        }),
      );
    } catch (err) {
      notify(t('setup.people.refreshFailed', { error: err instanceof ApiError ? `${err.detail} (${err.code})` : String(err) }), { tone: 'warning' });
    } finally {
      setBusy(false);
    }
  };

  const available = canEdit && !!session && personnelSource === 'server';
  return { refresh: available ? run : undefined, busy };
}
