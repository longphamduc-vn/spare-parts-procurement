import { useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { ApiError } from '../../../services/procurementApi';
import { contactsApi } from '../../../services/contactsApi';
import { useToast } from '../../common/Toast';

/**
 * "Refresh from EMS" for the contacts: procurement-api re-reads them in the stored EMS directory
 * (no EMS call). Offered to editors who are signed in (`refresh` is undefined otherwise).
 */
export function useContactsEmsRefresh(canEdit: boolean, reload: () => Promise<void>) {
  const { t } = useLanguage();
  const notify = useToast();
  const { session, getToken } = useAuth();
  const [busy, setBusy] = useState(false);

  const run = async () => {
    const token = getToken();
    if (!token) return;
    setBusy(true);
    try {
      const res = await contactsApi.emsRefresh(token);
      await reload();
      notify(
        t('sourcing.setup.ems.refreshed', {
          updated: res.updated.length,
          missing: res.not_found.length ? res.not_found.join(', ') : 0,
          when: res.directory_synced_at ? new Date(res.directory_synced_at).toLocaleString() : '—',
        }),
        res.not_found.length ? { tone: 'warning' } : undefined,
      );
    } catch (err) {
      notify(t('sourcing.setup.ems.refreshFailed', { error: err instanceof ApiError ? `${err.detail} (${err.code})` : String(err) }), { tone: 'warning' });
    } finally {
      setBusy(false);
    }
  };
  return { refresh: canEdit && session ? run : undefined, busy };
}
