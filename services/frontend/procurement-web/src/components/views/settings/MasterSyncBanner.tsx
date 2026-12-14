import React from 'react';
import { AlertTriangle, Database, Loader2, RefreshCw } from 'lucide-react';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';

/**
 * Where the master data comes from (procurement-api or this browser), the last save error,
 * and in dev mode a button to put the sample data on an empty server.
 */
export const MasterSyncBanner: React.FC = () => {
  const { sync, reload, processes, lines, master } = useMasterData();
  const { t } = useLanguage();
  const empty = processes.length === 0 && lines.length === 0 && master.teams.length === 0 && master.emNos.length === 0;

  if (sync.mode === 'local') return null;
  return (
    <div className="space-y-2 text-xs">
      {sync.error && (
        <div role="alert" className="flex items-start gap-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">
            {sync.mode === 'error'
              ? t('master.loadFailed', 'Master data could not be read from procurement-api:')
              : t('master.saveFailed', 'The change was not saved; the list shows what is stored:')}{' '}
            {sync.error}
          </span>
          <button type="button" onClick={() => void reload()} className="flex items-center gap-1 font-bold hover:underline">
            <RefreshCw className="w-3.5 h-3.5" /> {t('master.reload', 'Reload')}
          </button>
        </div>
      )}
      {(sync.mode === 'loading' || sync.saving) && (
        <p role="status" className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          {sync.saving ? t('master.saving', 'Saving…') : t('master.loading', 'Reading master data…')}
        </p>
      )}
      {sync.mode === 'server' && empty && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
          <Database className="w-4 h-4 text-blue-600" />
          <span className="flex-1">
            {t('master.empty', 'No master data yet. Add processes first, then lines, teams and EM Nos.')}
          </span>
        </div>
      )}
    </div>
  );
};
