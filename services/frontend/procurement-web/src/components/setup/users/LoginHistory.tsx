import React, { useCallback, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { Badge, BadgeVariant } from '../../common/Badge';
import { inputClass } from '../../common/Drawer';
import { ApiError, LoginEvent, LoginEventKind, usersApi } from '../../../services/procurementApi';
import { formatSyncTime } from '../../../utils/itemSync';

const VARIANT: Record<LoginEventKind, BadgeVariant> = { login: 'success', failed: 'danger', logout: 'neutral' };
const KINDS: LoginEventKind[] = ['login', 'failed', 'logout'];

interface Filter {
  ssoId: string;
  event: LoginEventKind | '';
}

const useEventLabels = (): Record<LoginEventKind, string> => {
  const { t } = useLanguage();
  return {
    login: t('users.loginEventLogin', 'Signed in'),
    failed: t('users.loginEventFailed', 'Failed'),
    logout: t('users.loginEventLogout', 'Signed out'),
  };
};

/** Login log of Setup > Users & roles (ADMIN): loaded when opened, filtered by user and result. */
export const LoginHistory: React.FC = () => {
  const { getToken } = useAuth();
  const { t } = useLanguage();
  const [events, setEvents] = useState<LoginEvent[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>({ ssoId: '', event: '' });

  const load = useCallback(
    async (f: Filter) => {
      const token = getToken();
      if (!token) return;
      setLoading(true);
      setError(null);
      try {
        setEvents((await usersApi.loginHistory(token, { ssoId: f.ssoId.trim(), event: f.event })).events);
      } catch (err) {
        setError(err instanceof ApiError ? `${err.code}: ${err.detail}` : String(err));
      } finally {
        setLoading(false);
      }
    },
    [getToken],
  );

  return (
    <details
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 p-3 text-xs"
      onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && events === null && void load(filter)}
    >
      <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
        {t('users.loginHistory', 'Login history')}
      </summary>
      <Filters filter={filter} loading={loading} onChange={setFilter} onApply={(f) => void load(f)} />
      {error && <p className="mt-2 text-rose-600 dark:text-rose-400" role="alert">{error}</p>}
      {events && events.length === 0 && !error && (
        <p className="mt-2 text-slate-500 dark:text-slate-400">{t('users.loginHistoryEmpty', 'No sign-in recorded for this filter.')}</p>
      )}
      {events && events.length > 0 && <EventTable events={events} />}
    </details>
  );
};

interface FiltersProps {
  filter: Filter;
  loading: boolean;
  onChange: (f: Filter) => void;
  onApply: (f: Filter) => void;
}

const Filters: React.FC<FiltersProps> = ({ filter, loading, onChange, onApply }) => {
  const { t } = useLanguage();
  const label = useEventLabels();
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <input
        className={`${inputClass} !w-48`}
        placeholder={t('users.loginHistoryUser', 'Login name')}
        value={filter.ssoId}
        onChange={(e) => onChange({ ...filter, ssoId: e.target.value })}
        onKeyDown={(e) => e.key === 'Enter' && onApply(filter)}
      />
      <select
        className={`${inputClass} !w-40`}
        value={filter.event}
        aria-label={t('users.loginColResult', 'Result')}
        onChange={(e) => {
          const next = { ...filter, event: e.target.value as LoginEventKind | '' };
          onChange(next);
          onApply(next);
        }}
      >
        <option value="">{t('users.loginHistoryAll', 'All results')}</option>
        {KINDS.map((k) => (
          <option key={k} value={k}>{label[k]}</option>
        ))}
      </select>
      <button
        type="button"
        className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        onClick={() => onApply(filter)}
        disabled={loading}
        aria-label={t('auth.retryNow', 'Retry now')}
      >
        {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
};

const EventTable: React.FC<{ events: LoginEvent[] }> = ({ events }) => {
  const { t } = useLanguage();
  const label = useEventLabels();
  return (
    <table className="mt-2 w-full table-fixed" data-testid="login-history">
      <thead className="text-left text-[11px] text-slate-500 dark:text-slate-400">
        <tr>
          <th className="w-36 py-1 pr-3 font-semibold">{t('users.loginColTime', 'Time')}</th>
          <th className="py-1 pr-3 font-semibold">{t('users.loginColUser', 'User')}</th>
          <th className="w-20 py-1 pr-3 font-semibold">{t('users.loginColMethod', 'Method')}</th>
          <th className="w-56 py-1 pr-3 font-semibold">{t('users.loginColResult', 'Result')}</th>
          <th className="w-32 py-1 font-semibold">{t('users.loginColIp', 'Address')}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {events.map((e, i) => (
          <tr key={`${e.at}-${i}`} className="text-slate-600 dark:text-slate-300 align-top">
            <td className="py-1 pr-3 font-mono tabular-nums whitespace-nowrap">{formatSyncTime(e.at)}</td>
            <td className="py-1 pr-3 truncate" title={e.user_agent}>
              {e.employee_name || e.sso_id || '—'}
              {e.employee_name && <span className="ml-1 font-mono text-slate-500 dark:text-slate-400">{e.sso_id}</span>}
            </td>
            <td className="py-1 pr-3">{e.method === 'windows' ? 'Windows' : 'SSO'}</td>
            <td className="py-1 pr-3 truncate" title={e.code}>
              <Badge variant={VARIANT[e.event]}>{label[e.event]}</Badge>
              {e.code && <span className="ml-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">{e.code}</span>}
            </td>
            <td className="py-1 font-mono tabular-nums">{e.client_ip || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};
