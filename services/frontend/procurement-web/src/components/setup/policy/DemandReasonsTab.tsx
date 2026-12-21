import React from 'react';
import { DemandReasonConfig } from '../../../types';
import { Tag, Plus, Trash2, Pencil } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { SavedBy } from '../SavedBy';
import { DEFAULT_DEMAND_REASONS } from '../../../context/procurementDefaults';

const CORE_CODES = new Set(DEFAULT_DEMAND_REASONS.map((r) => r.code));

interface DemandReasonsTabProps {
  demandReasons: DemandReasonConfig[];
  onOpenAddModal: () => void;
  onEditReason: (reason: DemandReasonConfig) => void;
  onDeleteReason: (code: string) => void;
  /** config.reasons.edit: without it the list only reads (the server refuses a save too). */
  canEdit: boolean;
}

export const DemandReasonsTab: React.FC<DemandReasonsTabProps> = ({
  demandReasons,
  onOpenAddModal,
  onEditReason,
  onDeleteReason,
  canEdit,
}) => {
  const { t } = useLanguage();
  return (
    <div className="space-y-4 animate-fadeIn">
      <div className="bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Tag className="w-5 h-5 text-purple-600" />
              <span>{t('reasons.title', 'Purchase Requisition Reasons (BM, MP, Setup, MC & Custom Reasons)')}</span>
              <SavedBy storageKey="ops_procurement_demand_reasons_v2" />
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('reasons.intro', 'Add, edit and delete reason codes, titles, priority and production impact. Core codes and reasons used by requisitions can be edited but not deleted.')}
            </p>
          </div>

          {canEdit && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenAddModal}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-700 text-white transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>{t('reasons.add', 'Add New Reason')}</span>
            </button>
          </div>
          )}
        </div>

        {/* Reasons Table */}
        <div className="w-full overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full min-w-[700px] text-left text-xs table-auto">
            <thead className="bg-slate-50 dark:bg-slate-800/60 font-semibold uppercase tracking-wider text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-3 w-28">{t('reasons.code', 'Code')}</th>
                <th className="py-3 px-3 w-52">{t('reasons.label', 'Label / Reason Name')}</th>
                <th className="py-3 px-3 w-28">{t('reasons.priority', 'Priority')}</th>
                <th className="py-3 px-3 min-w-[200px]">{t('reasons.impact', 'Impact Description')}</th>
                {canEdit && <th className="py-3 px-3 w-20 text-right">{t('reasons.actions', 'Actions')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {demandReasons.map((reason) => {
                const isCoreReason = CORE_CODES.has(reason.code);
                return (
                  <tr key={reason.code} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-3 font-mono font-bold text-purple-600 dark:text-purple-400">
                      {reason.code}
                    </td>
                    <td className="py-3 px-3 font-semibold text-slate-900 dark:text-slate-100">
                      {reason.label}
                    </td>
                    <td className="py-3 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        reason.priority === 'URGENT' ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' :
                        reason.priority === 'HIGH' ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300' :
                        'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                      }`}>
                        {reason.priority}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400 text-[11px]">
                      {reason.impactDescription || '—'}
                    </td>
                    {canEdit && (
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onEditReason(reason)}
                        className="p-1 text-slate-500 hover:text-purple-600 rounded transition-colors dark:text-slate-400"
                        title="Edit reason"
                        aria-label={`Edit reason ${reason.code}`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {!isCoreReason && (
                        <button
                          type="button"
                          onClick={() => onDeleteReason(reason.code)}
                          className="p-1 text-slate-500 hover:text-rose-600 rounded transition-colors dark:text-slate-400"
                          title="Delete custom reason"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
