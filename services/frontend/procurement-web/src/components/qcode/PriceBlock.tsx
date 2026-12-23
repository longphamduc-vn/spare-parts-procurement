import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ItemStatus } from '../../services/itemsApi';
import { sitePriceRows } from '../../services/qcodeSource';
import { formatSyncTime } from '../../utils/itemSync';
import { qcodeStatusLabels, type UiLang } from '../../utils/qcodeStatusLabels';
import { translator } from '../../i18n/translate';

interface Props {
  status?: ItemStatus | null;
  lang: UiLang;
}

const fmtUsd = (val: number | null | undefined, digits = 2) =>
  typeof val === 'number' && !Number.isNaN(val) ? `$${val.toFixed(digits)}` : '—';

export const PriceBlock: React.FC<Props> = ({ status, lang }) => {
  const [sitesOpen, setSitesOpen] = useState(false);
  if (!status) return null;

  const rows = sitePriceRows(status);
  const labels = qcodeStatusLabels(lang);
  const t = translator(lang);
  const priceErr = status.step_errors?.price;

  return (
    <div id="section-price" className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-2">
      <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
        {t('qcodeBlocks.pricingTitle')}
      </div>

      {priceErr && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
          {labels.stepErrorWarn} {formatSyncTime(status.price_checked_at)}: {priceErr}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">PO USD (price-by-site)</div>
          <div className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
            {fmtUsd(status.unit_price_po, 2)}
          </div>
          {status.price_checked_at && (
            <div className="text-[10px] text-slate-500 tabular-nums dark:text-slate-400">{formatSyncTime(status.price_checked_at)}</div>
          )}
        </div>

        <div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            {t('qcodeBlocks.exactPoPrice')}
          </div>
          <div className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
            {fmtUsd(status.unit_price_po_exact, 4)}
          </div>
          {status.detail_checked_at && (
            <div className="text-[10px] text-slate-500 tabular-nums dark:text-slate-400">{formatSyncTime(status.detail_checked_at)}</div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/70 text-[11px]">
        <div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">{t('qcodeBlocks.refNew')}</div>
          <div className="tabular-nums text-slate-700 dark:text-slate-200">{fmtUsd(status.ref_price, 2)}</div>
        </div>
        <div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">{t('qcodeBlocks.refRepair')}</div>
          <div className="tabular-nums text-slate-700 dark:text-slate-200">{fmtUsd(status.ref_price_repair, 2)}</div>
        </div>
        <div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">{t('qcodeBlocks.refReuse')}</div>
          <div className="tabular-nums text-slate-700 dark:text-slate-200">{fmtUsd(status.ref_price_reuse, 2)}</div>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
          <button
            type="button"
            onClick={() => setSitesOpen((v) => !v)}
            className="flex items-center justify-between w-full text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
          >
            <span className="inline-flex items-center gap-1">
              {sitesOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              {t('qcodeBlocks.sitePrices')} ({rows.length})
            </span>
            {typeof status.unit_price_gap_pct === 'number' && (
              <span className="text-[10px] font-medium text-amber-700 dark:text-amber-400 tabular-nums">
                {t('qcodeBlocks.gap', { pct: status.unit_price_gap_pct.toFixed(1) })}
              </span>
            )}
          </button>

          {sitesOpen && (
            <table className="w-full mt-2 text-[11px] border-collapse">
              <thead>
                <tr className="text-left text-[10px] text-slate-500 border-b border-slate-200 dark:border-slate-700 dark:text-slate-400">
                  <th className="py-1">{t('qcodeBlocks.site')}</th>
                  <th className="py-1 text-right">USD</th>
                  <th className="py-1 text-right">{t('qcodeBlocks.note')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.org}
                    className={`border-b border-slate-100 dark:border-slate-800 last:border-0 ${
                      r.isOwn ? 'bg-blue-50/60 dark:bg-blue-950/30 font-semibold' : ''
                    }`}
                  >
                    <td className="py-1 text-slate-700 dark:text-slate-200">{r.org}</td>
                    <td className="py-1 text-right tabular-nums text-slate-800 dark:text-slate-100">
                      ${r.usd.toFixed(2)}
                    </td>
                    <td className="py-1 text-right text-[10px]">
                      {r.isOwn && (
                        <span className="text-blue-600 dark:text-blue-400 mr-1">
                          {t('qcodeBlocks.ownSite')}
                        </span>
                      )}
                      {r.isLowest && (
                        <span className="text-emerald-700 dark:text-emerald-400">
                          {t('qcodeBlocks.lowest')}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
};
