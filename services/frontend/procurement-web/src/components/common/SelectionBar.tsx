import React from 'react';
import { useLanguage } from '../../context/LanguageContext';

/** Buttons of the selection bar, in this order: one primary (blue), the others dark, delete last. */
export const selectionButton = {
  primary: 'px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold inline-flex items-center gap-1.5',
  secondary: 'px-3 py-1.5 rounded-lg bg-slate-800 dark:bg-slate-100 hover:bg-slate-700 dark:hover:bg-slate-200 font-semibold inline-flex items-center gap-1.5',
  danger: 'px-3 py-1.5 rounded-lg text-rose-300 dark:text-rose-700 hover:bg-rose-950/60 dark:hover:bg-rose-50 font-semibold inline-flex items-center gap-1.5',
} as const;

export interface SelectionBarProps {
  /** Number of selected rows, shown first. */
  count: number;
  /** Empties the selection (the Clear link, always last). */
  onClear: () => void;
  /** The screen's actions on the selection, styled with `selectionButton`. */
  children: React.ReactNode;
}

/** The floating bar while rows are selected: count, the screen's actions, Clear. */
export const SelectionBar: React.FC<SelectionBarProps> = ({ count, onClear, children }) => {
  const { t } = useLanguage();
  return (
    <div
      role="toolbar"
      aria-label={t('common.selectedCount', { n: count })}
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white dark:bg-white dark:text-slate-900 px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-3 text-xs animate-slideUp"
    >
      <span className="font-bold whitespace-nowrap">{t('common.selectedCount', { n: count })}</span>
      <span className="h-4 w-px bg-slate-700 dark:bg-slate-300" />
      {children}
      <button type="button" onClick={onClear} className="text-slate-300 hover:text-white dark:hover:text-slate-900 underline dark:text-slate-600 whitespace-nowrap">
        {t('common.clearSelection')}
      </button>
    </div>
  );
};
