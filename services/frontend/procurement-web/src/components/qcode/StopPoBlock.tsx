import React from 'react';
import { ShieldAlert, CheckCircle2 } from 'lucide-react';
import type { ItemStatus } from '../../services/itemsApi';
import { qcodeStatusLabels, type UiLang } from '../../utils/qcodeStatusLabels';
import { translator } from '../../i18n/translate';

interface Props {
  status?: ItemStatus | null;
  lang: UiLang;
}

export const StopPoBlock: React.FC<Props> = ({ status, lang }) => {
  if (!status) return null;
  const labels = qcodeStatusLabels(lang);
  const t = translator(lang);
  const isReactivated = !status.stop_po && !status.stop_po_reason && !!status.stop_po_requestor;

  if (!status.stop_po && !isReactivated) return null;

  return (
    <div
      id="section-stop-po"
      className={`p-3 rounded-xl border ${
        status.stop_po
          ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900'
          : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
      }`}
    >
      <div className="flex items-center gap-1.5 text-xs font-bold mb-1.5">
        {status.stop_po ? (
          <>
            <ShieldAlert className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
            <span className="text-rose-700 dark:text-rose-300">
              {labels.STOP_PO}
            </span>
          </>
        ) : (
          <>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span className="text-emerald-700 dark:text-emerald-300">
              {labels.stop_po_reactivated}
            </span>
          </>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
        {(status.stop_po_reason || status.stop_po) && (
          <div className="col-span-2">
            <dt className="text-slate-500 dark:text-slate-400">{t('qcodeBlocks.reason')}</dt>
            <dd className="text-slate-800 dark:text-slate-200 font-medium">
              {status.stop_po_reason ||
                t('qcodeBlocks.noReasonYet')}
            </dd>
          </div>
        )}
        {status.stop_po_desc && (
          <div className="col-span-2">
            <dt className="text-slate-500 dark:text-slate-400">{t('qcodeBlocks.details')}</dt>
            <dd className="text-slate-700 dark:text-slate-300">{status.stop_po_desc}</dd>
          </div>
        )}
        {status.stop_po_requestor && (
          <div>
            <dt className="text-slate-500 dark:text-slate-400">{t('qcodeBlocks.requestor')}</dt>
            <dd className="text-slate-800 dark:text-slate-200">{status.stop_po_requestor}</dd>
          </div>
        )}
        {status.stop_po_implemented_at && (
          <div>
            <dt className="text-slate-500 dark:text-slate-400">{t('qcodeBlocks.implementedAt')}</dt>
            <dd className="text-slate-800 dark:text-slate-200 tabular-nums">
              {status.stop_po_implemented_at}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
};
