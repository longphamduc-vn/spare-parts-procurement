import React, { useState } from 'react';
import { DownloadCloud, KeyRound, Loader2, Play, Square } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useConfirm } from '../../common/Confirm';
import { formatSyncTime } from '../../../utils/itemSync';
import type { EmsSyncStatus } from '../../../services/emsPoApi';
import { BTN_DANGER, BTN_PRIMARY, BTN_SECONDARY, CARD, Message } from '../../views/settings/items/ui';
import { isSsoError, progressPercent, syncErrorText } from './syncText';
import type { EmsSync } from './useEmsSync';

/**
 * Starting and following a sync run. "Run now" reads what a scheduled run reads (the current
 * month and the months with open lines); "Load missing months" is the long first load, back to the
 * first month of the settings, newest first.
 */
export const SyncRunCard: React.FC<{ sync: EmsSync; missing: number }> = ({ sync, missing }) => {
  const { t } = useLanguage();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = sync.overview?.status;
  if (!status) return null;

  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(syncErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const backfill = async () => {
    const ok = await confirm({
      title: t('emsSync.run.backfillTitle', 'Load the missing months?'),
      message: t('emsSync.run.backfillMessage', '{{n}} month block(s) are not loaded yet. Each takes a few minutes on EMS; the run can be stopped and resumed later.', { n: missing }),
      confirmLabel: t('emsSync.run.backfill', 'Load missing months'),
    });
    if (ok) await act(() => sync.start('backfill'));
  };
  const runNow = () => act(() => sync.start('schedule'));

  return (
    <section className={`${CARD} space-y-3 p-5`}>
      <header className="flex flex-wrap items-center gap-2">
        <div className="flex-1">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('emsSync.run.title', 'EMS PO sync')}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('emsSync.run.hint', 'Loads EMS in month blocks: normal POs, emergency POs and the issue history. EMS is read only.')}
          </p>
        </div>
        {!status.running && <RunButtons busy={busy} missing={missing} onBackfill={backfill} onRunNow={runNow} />}
      </header>

      {error && <Message tone="error" onClose={() => setError(null)} closeLabel={t('common.close', 'Close')}>{error}</Message>}
      {status.running ? (
        <RunningBar status={status} onStop={() => void act(sync.stop)} stopDisabled={busy} />
      ) : (
        <LastRun status={status} />
      )}
    </section>
  );
};

const RunButtons: React.FC<{ busy: boolean; missing: number; onBackfill: () => Promise<void>; onRunNow: () => Promise<void> }> = ({
  busy, missing, onBackfill, onRunNow,
}) => {
  const { t } = useLanguage();
  return (
    <>
      <button type="button" disabled={busy || missing === 0} onClick={() => void onBackfill()}
        title={missing === 0 ? t('emsSync.run.nothingMissing', 'Every month is loaded.') : undefined}
        className={`${BTN_SECONDARY} inline-flex items-center gap-1.5`}>
        <DownloadCloud className="h-3.5 w-3.5" /> {t('emsSync.run.backfill', 'Load missing months')}
      </button>
      <button type="button" disabled={busy} onClick={() => void onRunNow()}
        title={t('emsSync.run.runNowHint', 'The current month and the months that still hold open lines.')}
        className={`${BTN_PRIMARY} inline-flex items-center gap-1.5`}>
        <Play className="h-3.5 w-3.5" /> {t('emsSync.run.runNow', 'Run now')}
      </button>
    </>
  );
};

const RunningBar: React.FC<{ status: EmsSyncStatus; onStop: () => void; stopDisabled: boolean }> = ({ status, onStop, stopDisabled }) => {
  const { t } = useLanguage();
  return (
    <div className="flex flex-wrap items-center gap-3" aria-live="polite">
      <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
      <div className="min-w-[240px] flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {t('emsSync.run.progress', 'Block {{done}}/{{total}} · {{new}} new, {{changed}} changed, {{closed}} closed', {
              done: status.blocks_done + status.blocks_failed,
              total: status.blocks_total,
              new: status.lines_new,
              changed: status.lines_changed,
              closed: status.lines_closed,
            })}
          </span>
          {status.current && <span className="font-mono text-slate-500 dark:text-slate-400">{status.current}</span>}
          {status.blocks_failed > 0 && (
            <span className="font-semibold text-rose-700 dark:text-rose-400">
              {t('emsSync.run.failedCount', '{{n}} failed', { n: status.blocks_failed })}
            </span>
          )}
        </div>
        <progress
          value={progressPercent(status)}
          max={100}
          aria-label={t('emsSync.run.title', 'EMS PO sync')}
          className="block h-1.5 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:bg-blue-600 [&::-webkit-progress-bar]:bg-slate-100 dark:[&::-webkit-progress-bar]:bg-slate-800 [&::-webkit-progress-value]:bg-blue-600"
        />
      </div>
      <button type="button" onClick={onStop} disabled={stopDisabled} title={t('emsSync.run.stopHint', 'Stops after the block being loaded.')}
        className={`${BTN_DANGER} inline-flex items-center gap-1`}>
        <Square className="h-3 w-3" /> {t('emsSync.run.stop', 'Stop')}
      </button>
    </div>
  );
};

const LastRun: React.FC<{ status: EmsSyncStatus }> = ({ status }) => {
  const { t } = useLanguage();
  if (!status.finished_at) {
    return <p className="text-xs text-slate-500 dark:text-slate-400">{t('emsSync.run.none', 'No run since procurement-api started.')}</p>;
  }
  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-600 dark:text-slate-300">
        {t('emsSync.run.last', 'Last run ended {{at}}: {{done}} block(s) loaded, {{failed}} failed · {{new}} new, {{changed}} changed, {{closed}} closed.', {
          at: formatSyncTime(status.finished_at),
          done: status.blocks_done,
          failed: status.blocks_failed,
          new: status.lines_new,
          changed: status.lines_changed,
          closed: status.lines_closed,
        })}
      </p>
      {status.last_error && (
        <Message tone={isSsoError(status.last_error) ? 'warning' : 'error'}>
          {isSsoError(status.last_error) && (
            <span className="mb-1 flex items-center gap-1 font-semibold">
              <KeyRound className="h-3.5 w-3.5" /> {t('emsSync.run.ssoNeeded', 'EMS needs the SSO sign-in of this PC: sign in, then run again.')}
            </span>
          )}
          <span className="font-mono">{status.last_error}</span>
        </Message>
      )}
    </div>
  );
};
