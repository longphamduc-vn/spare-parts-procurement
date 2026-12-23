import React from 'react';
import { Download, FileSpreadsheet, Image as ImageIcon, ListChecks, RefreshCw } from 'lucide-react';
import { MenuButton, type MenuItem } from '../../common/MenuButton';
import { useLanguage } from '../../../context/LanguageContext';
import { PageToolbar } from '../../common/PageToolbar';
import { qcodeStatusLabels } from '../../../utils/qcodeStatusLabels';
import { refreshPhaseLabel, refreshProgressPct } from '../../../services/qcodeSource';
import type { useQCodeEmsData } from '../../../hooks/useQCodeEmsData';
import { buttonClass } from '../../common/Drawer';
import { formatAuditDateTime } from '../../../utils/replenishmentGrouping';

/** What the toolbar reads of the EMS data: the refresh runs and their progress. */
type EmsRefresh = Pick<ReturnType<typeof useQCodeEmsData>, 'refreshJob' | 'refreshStarting' | 'detailRun'>;

/** SSO mode: refresh EMS prices of the selection (or the page), with its progress in the label. */
const RefreshPricesButton: React.FC<{ ems: EmsRefresh; selectedCount: number; disabled: boolean; onRefresh: () => void }> = ({
  ems,
  selectedCount,
  disabled,
  onRefresh,
}) => {
  const { language, t } = useLanguage();
  const labels = qcodeStatusLabels(language);
  const { refreshJob, refreshStarting, detailRun } = ems;
  const phase = refreshJob ? refreshPhaseLabel(refreshJob.phase, language) : '';
  const running = refreshStarting || Boolean(refreshJob?.running) || Boolean(detailRun);
  let label = selectedCount > 0 ? t('common.refreshFromEmsCount', { count: selectedCount }) : t('common.refreshFromEms');
  if (detailRun) label = `${labels.refreshing} detail (${detailRun.done}/${detailRun.total})`;
  else if (refreshJob?.running) label = `${labels.refreshing}${phase ? ` ${phase}` : ''} (${refreshJob.done + refreshJob.skipped}/${refreshJob.total})`;
  return (
    <button
      type="button"
      disabled={running || disabled}
      title={t('qcode.refreshPricesHint')}
      onClick={onRefresh}
      className={`${buttonClass.secondary} whitespace-nowrap`}
    >
      <RefreshCw className={`w-3.5 h-3.5${running ? ' animate-spin' : ''}`} />
      {label}
    </button>
  );
};

/** The tab line: counts, reset, export and EMS refresh. The refresh progress lies on it, so the page does not shift while it runs. */
export const QCodeLookupToolbar: React.FC<{
  shown: number;
  total: number;
  loading: boolean;
  onReset?: () => void;
  ems?: EmsRefresh;
  lastSynced?: string | null;
  /** Rows the refresh acts on when some are selected (0: the page). */
  selectedCount: number;
  refreshDisabled: boolean;
  onRefresh: () => void;
  onExport: () => void;
  onExportWithImages?: () => void;
  exportingImages?: boolean;
}> = ({ shown, total, loading, onReset, ems, lastSynced, selectedCount, refreshDisabled, onRefresh, onExport, onExportWithImages, exportingImages }) => {
  const { t } = useLanguage();
  const job = ems?.refreshJob;
  const syncedText = lastSynced ? formatAuditDateTime(lastSynced) : '';
  const exportItems: MenuItem[] = [
    {
      id: 'plain',
      label: t('qcode.grid.exportPlain', 'Export (.xlsx)'),
      icon: <Download className="w-3.5 h-3.5" />,
      onSelect: onExport,
      disabled: !shown,
      title: shown ? undefined : t('common.exportEmpty'),
    },
    ...(onExportWithImages
      ? [
          {
            id: 'images',
            label: t('qcode.grid.exportWithImages', 'Export with images (.xlsx)'),
            icon: <ImageIcon className="w-3.5 h-3.5" />,
            onSelect: onExportWithImages,
            disabled: !shown || Boolean(exportingImages),
            title: shown ? undefined : t('common.exportEmpty'),
          },
        ]
      : []),
  ];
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
          {ems && syncedText && syncedText !== '—' && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap mr-1" title={t('qcode.syncedTip', { time: syncedText })}>
              {t('qcode.synced', { time: syncedText })}
            </span>
          )}
          <MenuButton tour="qcode-export-csv" label={t('setup.menu.excel')} icon={<FileSpreadsheet className="w-3.5 h-3.5" />} items={exportItems} />
          {ems && <RefreshPricesButton ems={ems} selectedCount={selectedCount} disabled={refreshDisabled} onRefresh={onRefresh} />}
        </>
      }
    />
  );
};
