import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { itemsApi, type ItemStatus } from '../../services/itemsApi';
import type { UiLang } from '../../utils/qcodeStatusLabels';
import { translator } from '../../i18n/translate';

interface Props {
  code: string;
  status?: ItemStatus | null;
  token: string | null;
  lang: UiLang;
  onUpdated?: (status: ItemStatus) => void;
}

const FIVE_MIN_MS = 5 * 60 * 1000;

export const EmsDetailBlock: React.FC<Props> = ({ code, status, token, lang, onUpdated }) => {
  const t = translator(lang);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkedAtMs = status?.detail_checked_at ? Date.parse(status.detail_checked_at) : NaN;
  const elapsedMs = Number.isFinite(checkedAtMs) ? Date.now() - checkedAtMs : Infinity;
  const recentlyChecked = elapsedMs >= 0 && elapsedMs < FIVE_MIN_MS;
  const minsAgo = recentlyChecked ? Math.max(1, Math.floor(elapsedMs / 60000)) : 0;
  // Re-render every minute while the 5-minute guard runs, so the label ticks and the button re-enables.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!recentlyChecked) return undefined;
    const timer = window.setInterval(() => setTick((n) => n + 1), 60 * 1000);
    return () => window.clearInterval(timer);
  }, [recentlyChecked]);

  const handleFetch = async () => {
    if (!token || loading || recentlyChecked) return;
    setLoading(true);
    setError(null);
    try {
      const res = await itemsApi.refreshDetail(token, code, false);
      if (res.status) {
        onUpdated?.(res.status);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('qcodeBlocks.emsDetailFailed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div id="section-ems-detail" className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
          {t('qcodeBlocks.emsDetailTitle')}
        </span>
        <button
          type="button"
          onClick={handleFetch}
          disabled={!token || loading || recentlyChecked}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          {t('qcodeBlocks.emsDetailLoad')}
        </button>
      </div>

      {recentlyChecked && (
        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          {t('qcodeBlocks.updatedMinsAgo', { mins: minsAgo })}
        </div>
      )}

      {error && (
        <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium" role="alert">
          {error}
        </div>
      )}
    </div>
  );
};
