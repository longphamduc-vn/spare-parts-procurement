import React from 'react';
import { useReplenishment } from '../../../context/ReplenishmentContext';
import { useLanguage } from '../../../context/LanguageContext';
import { buttonClass } from '../../common/Drawer';
import { SelectionBar, selectionButton } from '../../qcode/table/QCodeTable';
import { lookupQCode } from '../../../data/nexacroItems';
import type { PurchasePrepItem } from '../../../types/replenishment';

/** Part lookup's selection bar for the selected lines: what is ready, what is not, remove and create. */
export const SubmitBar: React.FC<{
  submittable: PurchasePrepItem[];
  total: number;
  reasonSummary: string;
  blockedCount: number;
  warnCount: number;
  selectedCount: number;
  onRemoveSelected: () => void;
  onClear: () => void;
  onCreate: () => void;
}> = ({ submittable, total, reasonSummary, blockedCount, warnCount, selectedCount, onRemoveSelected, onClear, onCreate }) => {
  const { t } = useLanguage();
  if (selectedCount === 0) return null;
  const money = total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <SelectionBar count={selectedCount} onClear={onClear}>
      <span className="whitespace-nowrap">
        {t('purchasePrep.readyTotal', { count: submittable.length, total: money })}
      </span>
      {reasonSummary && <span className="text-slate-300 dark:text-slate-600 whitespace-nowrap">{reasonSummary}</span>}
      {blockedCount > 0 && <span className="text-rose-300 dark:text-rose-700 whitespace-nowrap">{t('purchasePrep.blockedCount', { count: blockedCount })}</span>}
      {warnCount > 0 && <span className="text-amber-300 dark:text-amber-700 whitespace-nowrap">{t('purchasePrep.warnCount', { count: warnCount })}</span>}
      <span className="h-4 w-px bg-slate-700 dark:bg-slate-300" />
      <button type="button" onClick={onCreate} disabled={submittable.length === 0} className={`${selectionButton.primary} disabled:opacity-40 disabled:cursor-not-allowed`}>
        {submittable.length === 1 ? t('purchasePrep.createOne') : t('purchasePrep.create', { count: submittable.length })}
      </button>
      <button type="button" onClick={onRemoveSelected} className={selectionButton.secondary}>
        {t('purchasePrep.removeSelected')}
      </button>
    </SelectionBar>
  );
};

/** Asks before the requisitions are created, listing them. */
export const ConfirmSubmitDialog: React.FC<{
  submittable: PurchasePrepItem[];
  blockedCount: number;
  onCancel: () => void;
  onCreate: () => void;
}> = ({ submittable, blockedCount, onCancel, onCreate }) => {
  const { customNames, teamName } = useReplenishment();
  const { t } = useLanguage();
  return (
      <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/50 animate-fadeIn" onClick={onCancel}>
        <div
          role="dialog"
          aria-modal="true"
          className="w-full max-w-2xl bg-surface dark:bg-slate-900 rounded-2xl shadow-2xl p-5 space-y-3 text-xs animate-scaleUp"
          onClick={(e) => e.stopPropagation()}
        >
          <h3 className="text-sm font-bold">{t('purchasePrep.confirmTitle', { count: submittable.length })}</h3>
          <ul className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {submittable.map((l) => {
              const item = lookupQCode(l.itemCode);
              return (
                <li key={l.id} className="py-1.5 grid grid-cols-[90px_1fr_110px_70px_50px_150px_80px] gap-2 items-center">
                  <span className="font-mono font-bold">{l.itemCode}</span>
                  <span className="truncate text-slate-500 dark:text-slate-400">{customNames[l.itemCode] || item?.description}</span>
                  <span className="truncate">{teamName(l.team)} · {l.processStep}</span>
                  <span className="font-mono">
                    {l.quantity} {item?.uom}
                  </span>
                  <span className="font-semibold">{l.demandType}</span>
                  <span className="font-mono truncate">{l.emNo}</span>
                  <span className="text-right font-mono">${((item?.unit_price_sp ?? 0) * l.quantity).toFixed(2)}</span>
                </li>
              );
            })}
          </ul>
          {blockedCount > 0 && <p className="text-rose-600">{t('purchasePrep.blockedStay', { count: blockedCount })}</p>}
          <p className="text-slate-500 dark:text-slate-400">
            {t('purchasePrep.confirmNote')}
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onCancel} className={buttonClass.secondary}>
              {t('common.cancel')}
            </button>
            <button type="button" onClick={onCreate} className={buttonClass.primary}>
              {t('purchasePrep.confirmCreate')}
            </button>
          </div>
        </div>
      </div>
  );
};
