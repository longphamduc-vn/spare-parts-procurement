import React from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { isSsoDataMode } from '../../data/dataMode';
import { itemsApi, type ItemStatusHistoryRow } from '../../services/itemsApi';
import { formatSyncTime } from '../../utils/itemSync';
import { useLoad } from '../../hooks/useLoad';
import type { qcodeStatusLabels } from '../../utils/qcodeStatusLabels';

interface Props {
  code: string;
  /** Changes when EMS was read again for the code: the history is then read again too. */
  checkedAt: string;
  labels: ReturnType<typeof qcodeStatusLabels>;
}

/** Q-code drawer, status history tab: each EMS field change with its time and source (signed in only). */
export const StatusHistoryTab: React.FC<Props> = ({ code, checkedAt, labels }) => {
  const { getToken } = useAuth();
  const ssoMode = isSsoDataMode();
  const token = ssoMode ? getToken() : null;
  const { data, loading: historyLoading, error } = useLoad(
    token ? () => itemsApi.getItemHistory(token, code, 100, 0).then((res) => res.items) : null,
    [code, checkedAt, token],
  );
  const statusHistory: ItemStatusHistoryRow[] = data ?? [];

  return (
      <div id="qd-tab-statusHistory" className="space-y-3 text-xs">
        {historyLoading ? (
          <div className="py-8 text-center text-slate-500 inline-flex items-center gap-2 w-full justify-center dark:text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" /> {labels.loadingCatalog}
          </div>
        ) : error ? (
          <p className="py-6 text-center text-rose-600 dark:text-rose-400">{error}</p>
        ) : statusHistory.length === 0 ? (
          <p className="py-6 text-center text-slate-500 dark:text-slate-400">{labels.noStatusHistory}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-[10px] uppercase text-slate-500 border-b border-slate-100 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-1.5 pr-3">{labels.colChangedAt}</th>
                  <th className="py-1.5 pr-3">{labels.colField}</th>
                  <th className="py-1.5 pr-3">{labels.colChange}</th>
                  <th className="py-1.5">{labels.colSource}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {statusHistory.map((h) => {
                  const sourceLabel =
                    h.source === 'daily'
                      ? labels.sourceDaily
                      : h.source === 'first'
                        ? labels.sourceFirst
                        : labels.sourceManual;
                  return (
                    <tr key={h.id}>
                      <td className="py-1.5 pr-3 font-mono whitespace-nowrap text-slate-500 dark:text-slate-400">
                        {formatSyncTime(h.changed_at)}
                      </td>
                      <td className="py-1.5 pr-3 font-mono font-semibold text-slate-700 dark:text-slate-300">
                        {h.field}
                      </td>
                      <td className="py-1.5 pr-3 font-mono">
                        <span className="text-slate-500 dark:text-slate-400">{h.old_value || '—'}</span>
                        <span className="mx-1 text-slate-500 dark:text-slate-400">→</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {h.new_value || '—'}
                        </span>
                      </td>
                      <td className="py-1.5 text-slate-500 dark:text-slate-400">{sourceLabel}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
  );
};
