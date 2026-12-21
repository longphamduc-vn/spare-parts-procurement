import React from 'react';
import type { ItemStatus, TeamStockEntry } from '../../services/itemsApi';
import { formatSyncTime } from '../../utils/itemSync';
import { qcodeStatusLabels, type UiLang } from '../../utils/qcodeStatusLabels';
import { translator } from '../../i18n/translate';

interface Props {
  status?: ItemStatus | null;
  fallbackItem?: {
    onhand_qty?: number | null;
    allocated_qty?: number | null;
    available_qty?: number | null;
    transfer_qty?: number | null;
    wait_repair_qty?: number | null;
  };
  teamStock?: TeamStockEntry[];
  lang: UiLang;
  showWhenEmpty?: boolean;
}

const fmtQty = (val: number | null | undefined) =>
  typeof val === 'number' && !Number.isNaN(val) ? val.toLocaleString() : '—';

export const StockBlock: React.FC<Props> = ({ status, fallbackItem, teamStock, lang, showWhenEmpty = false }) => {
  const rows = teamStock ?? status?.team_stock ?? [];
  const hasSummary = Boolean(status || fallbackItem);
  if (!hasSummary && rows.length === 0 && !showWhenEmpty) return null;
  const labels = qcodeStatusLabels(lang);
  const t = translator(lang);
  const stockErr = status?.step_errors?.stock;

  const cells: { label: string; value: number | null | undefined }[] = hasSummary
    ? [
        { label: t('qcodeBlocks.onhand'), value: status ? status.onhand_qty : fallbackItem?.onhand_qty },
        { label: t('qcodeBlocks.allocated'), value: status ? status.allocated_qty : fallbackItem?.allocated_qty },
        { label: t('qcodeBlocks.available'), value: status ? status.available_qty : fallbackItem?.available_qty },
        { label: t('qcodeBlocks.transfer'), value: status ? status.stock_transfer_qty : fallbackItem?.transfer_qty },
        { label: t('qcodeBlocks.repairRequest'), value: status ? status.stock_repair_request_qty : null },
        { label: t('qcodeBlocks.waitRepair'), value: status ? status.stock_wait_repair_qty : fallbackItem?.wait_repair_qty },
      ]
    : [];

  return (
    <div id="section-stock" className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-2">
      {hasSummary && (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
              {t('qcodeBlocks.stockSiteWide')}
            </span>
            {status?.stock_checked_at && (
              <span className="text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                {formatSyncTime(status.stock_checked_at)}
              </span>
            )}
          </div>

          {stockErr && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
              {labels.stepErrorWarn} {formatSyncTime(status.stock_checked_at)}: {stockErr}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 text-xs">
            {cells.map((c) => (
              <div key={c.label}>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">{c.label}</div>
                <div className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                  {fmtQty(c.value)}
                </div>
              </div>
            ))}
          </div>

          <div className="text-[10px] text-slate-500 dark:text-slate-400 italic">
            {t('qcodeBlocks.fifoNote')}
          </div>
        </>
      )}

      <div className={hasSummary ? 'pt-2 border-t border-slate-200/70 dark:border-slate-700/70 space-y-1.5' : 'space-y-1.5'}>
        <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
          {t('qcodeBlocks.deptStockTitle')}
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          {t('qcodeBlocks.deptStockSource')}
        </p>
        {rows.length === 0 ? (
          <div className="text-[11px] text-slate-500 italic dark:text-slate-400">
            {t('qcodeBlocks.deptStockEmpty')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] border-collapse">
              <thead>
                <tr className="text-left text-[10px] text-slate-500 border-b border-slate-200 dark:border-slate-700 dark:text-slate-400">
                  <th className="py-1 pr-2 font-semibold">{t('qcodeBlocks.department')}</th>
                  <th className="py-1 px-2 text-right font-semibold">{t('qcodeBlocks.onhand')}</th>
                  <th className="py-1 px-2 text-right font-semibold">{t('qcodeBlocks.issuing')}</th>
                  <th className="py-1 pl-2 font-semibold">{t('qcodeBlocks.note')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((r, idx) => (
                  <tr key={`${r.department_code}-${r.department_name}-${idx}`}>
                    <td className="py-1 pr-2 text-slate-700 dark:text-slate-200">
                      <span className="font-medium">{r.department_name || r.department_code || '—'}</span>
                      {r.department_code && r.department_name && (
                        <span className="ml-1 text-[10px] text-slate-500 font-mono dark:text-slate-400">({r.department_code})</span>
                      )}
                    </td>
                    <td className="py-1 px-2 text-right font-mono font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                      {r.onhand_qty.toLocaleString()}
                    </td>
                    <td className="py-1 px-2 text-right font-mono font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                      {r.issuing_qty.toLocaleString()}
                    </td>
                    <td className="py-1 pl-2 text-slate-500 dark:text-slate-400">
                      {r.note || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
