import React from 'react';
import { FileSpreadsheet, ListChecks, Loader2, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { PageToolbar } from '../../common/PageToolbar';
import { qcodeStatusLabels } from '../../../utils/qcodeStatusLabels';
import { refreshPhaseLabel, refreshProgressPct } from '../../../services/qcodeSource';
import type { useQCodeEmsData } from '../../../hooks/useQCodeEmsData';

type EmsData = ReturnType<typeof useQCodeEmsData>;

/** SSO mode: refresh EMS prices of the selection (or the page), with its progress in the label. */
const RefreshPricesButton: React.FC<{ ems: EmsData; disabled: boolean; onRefresh: () => void }> = ({ ems, disabled, onRefresh }) => {
  const { language, t } = useLanguage();
  const labels = qcodeStatusLabels(language);
  const { refreshJob, refreshStarting, detailRun } = ems;
  const phase = refreshJob ? refreshPhaseLabel(refreshJob.phase, language) : '';
  let label: string = labels.refreshPrices;
  if (detailRun) label = `${labels.refreshing} detail (${detailRun.done}/${detailRun.total})`;
  else if (refreshJob?.running) label = `${labels.refreshing}${phase ? ` ${phase}` : ''} (${refreshJob.done + refreshJob.skipped}/${refreshJob.total})`;
  return (
    <button
      type="button"
      disabled={refreshStarting || Boolean(refreshJob?.running) || Boolean(detailRun) || disabled}
      title={t('qcode.refreshPricesHint')}
      onClick={onRefresh}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
    >
      {refreshStarting || refreshJob?.running || detailRun ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
      {label}
    </button>
  );
};

/** The tab line: counts, reset, EMS refresh and export. The refresh progress lies on it, so the page does not shift while it runs. */
export const QCodeLookupToolbar: React.FC<{
  shown: number;
  total: number;
  loading: boolean;
  onReset?: () => void;
  ems?: EmsData;
  refreshDisabled: boolean;
  onRefresh: () => void;
  onExport: () => void;
}> = ({ shown, total, loading, onReset, ems, refreshDisabled, onRefresh, onExport }) => {
  const { t } = useLanguage();
  const job = ems?.refreshJob;
  return (
    <PageToolbar
      tabs={[{ id: 'list', label: t('qcode.codeList'), icon: <ListChecks className="w-4 h-4" /> }]}
      active="list"
      count={t('qcode.itemsShown', { shown, total })}
      loading={loading}
      onReset={onReset}
      progress={job?.running ? refreshProgressPct(job) : undefined}
      actions={
        <>
          {ems && <RefreshPricesButton ems={ems} disabled={refreshDisabled} onRefresh={onRefresh} />}
          <button
            type="button"
            data-tour="qcode-export-csv"
            onClick={onExport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> {t('common.exportCsv')}
          </button>
        </>
      }
    />
  );
};
