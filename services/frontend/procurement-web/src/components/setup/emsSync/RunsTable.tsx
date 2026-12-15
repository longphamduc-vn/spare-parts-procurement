import React from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { formatSyncTime } from '../../../utils/itemSync';
import type { EmsSyncRun } from '../../../services/emsPoApi';
import { CARD, TD, TH } from '../../views/settings/items/ui';

const TRIGGER_LABEL: Record<string, string> = { schedule: 'Schedule / Run now', backfill: 'Missing months', months: 'Picked months' };

/** The latest sync runs, newest first. */
export const RunsTable: React.FC<{ runs: EmsSyncRun[] }> = ({ runs }) => {
  const { t } = useLanguage();
  return (
    <section className={CARD}>
      <h3 className="px-5 pt-4 pb-2 text-sm font-bold text-slate-900 dark:text-slate-100">{t('emsSync.runs.title', 'Recent runs')}</h3>
      {runs.length === 0 ? (
        <p className="px-5 pb-5 text-xs text-slate-500 dark:text-slate-400">{t('emsSync.runs.empty', 'No run yet: start one above.')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full table-fixed">
            <thead>
              <tr>
                <th className={`${TH} w-36`}>{t('emsSync.runs.started', 'Started')}</th>
                <th className={`${TH} w-40`}>{t('emsSync.runs.trigger', 'Kind')}</th>
                <th className={`${TH} w-28`}>{t('emsSync.runs.by', 'By')}</th>
                <th className={`${TH} w-20 text-right`}>{t('emsSync.runs.blocks', 'Blocks')}</th>
                <th className={`${TH} w-20 text-right`}>{t('emsSync.runs.new', 'New')}</th>
                <th className={`${TH} w-20 text-right`}>{t('emsSync.runs.changed', 'Changed')}</th>
                <th className={`${TH} w-20 text-right`}>{t('emsSync.runs.closed', 'Closed')}</th>
                <th className={TH}>{t('emsSync.runs.error', 'Error')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {runs.map((run) => (
                <tr key={run.id}>
                  <td className={`${TD} font-mono tabular-nums`}>{formatSyncTime(run.started_at)}</td>
                  <td className={TD}>
                    {t(`emsSync.trigger.${run.trigger}`, TRIGGER_LABEL[run.trigger] ?? run.trigger)}
                    {!run.finished_at && <span className="ml-1 text-amber-700 dark:text-amber-300">{t('emsSync.runs.running', '(running)')}</span>}
                  </td>
                  <td className={`${TD} truncate`} title={run.started_by}>{run.started_by || t('emsSync.runs.scheduler', 'Scheduler')}</td>
                  <td className={`${TD} text-right font-mono tabular-nums`}>
                    {run.blocks_done}
                    {run.blocks_failed > 0 && <span className="text-rose-700 dark:text-rose-400"> / {run.blocks_failed}</span>}
                  </td>
                  <td className={`${TD} text-right font-mono tabular-nums`}>{run.lines_new}</td>
                  <td className={`${TD} text-right font-mono tabular-nums`}>{run.lines_changed}</td>
                  <td className={`${TD} text-right font-mono tabular-nums`}>{run.lines_closed}</td>
                  <td className={`${TD} truncate text-rose-700 dark:text-rose-400`} title={run.error}>{run.error}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
