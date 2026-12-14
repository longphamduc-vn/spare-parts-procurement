import React from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, LayoutGrid, Rows3 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { qcodeStatusLabels } from '../../../utils/qcodeStatusLabels';
import { PAGE_SIZES } from '../../../services/catalogSearch';
import { SortHeader, type SortState } from '../../common/SortHeader';

/** Sort key of each Part lookup column; a screen gives its own keys (undefined = not sortable). */
export interface QCodeSortKeys<F extends string> {
  code?: F;
  description?: F;
  verdict?: F;
  stock?: F;
  moq?: F;
  leadTime?: F;
  price?: F;
}

/**
 * The column titles of a Q-Code table, as Part lookup shows them. `afterDescription` and
 * `beforeInApp` add the screen's own columns at those two places.
 */
export function QCodeTableHead<F extends string>({
  sort,
  onSort,
  keys,
  allSelected,
  onToggleAll,
  afterDescription,
  beforeInApp,
}: {
  sort: SortState<F>;
  onSort: (field: F) => void;
  keys: QCodeSortKeys<F>;
  allSelected: boolean;
  onToggleAll: () => void;
  afterDescription?: React.ReactNode;
  beforeInApp?: React.ReactNode;
}) {
  const { t, language } = useLanguage();
  const labels = qcodeStatusLabels(language);
  const col = (key: F | undefined, label: string, className: string, align: 'left' | 'right' = 'left', title?: string) =>
    key ? (
      <SortHeader field={key} label={label} sort={sort} onSort={onSort} className={className} align={align} title={title} />
    ) : (
      <th className={`py-2.5 px-3 ${className} ${align === 'right' ? 'text-right' : ''}`} title={title}>
        {label}
      </th>
    );
  return (
    <thead className="bg-slate-50 dark:bg-slate-800/60 font-semibold uppercase tracking-wider whitespace-nowrap text-[10px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
      <tr>
        <th className="py-2.5 px-3 w-8">
          <input type="checkbox" checked={allSelected} onChange={onToggleAll} aria-label="Select all" />
        </th>
        {col(keys.code, t('qcode.colQCode', 'Q-Code'), 'w-32', 'left', 'Q-Code, model and EMS item status (interlocks applied)')}
        {col(keys.description, t('qcode.colDescription', 'Description'), 'min-w-[240px]', 'left', t('qcode.colDescriptionTip'))}
        {afterDescription}
        {col(keys.verdict, labels.colVerdict, 'w-36')}
        {col(keys.stock, t('qcode.colStock'), 'w-24', 'right', `Avail / Onhand / Alloc (${labels.stockNote})`)}
        {col(keys.moq, labels.colMoq, 'w-16', 'right', labels.colMoqTip)}
        {col(keys.leadTime, t('qcode.colLeadTime'), 'w-24', 'right', labels.colLeadTimeTip)}
        {col(keys.price, labels.colPoPrice, 'w-32', 'right', labels.colPoPriceTip)}
        {beforeInApp}
        <th className="py-2.5 px-3 text-right">{t('qcode.colInApp')}</th>
      </tr>
    </thead>
  );
}

/** Columns of the Part lookup table (for an empty-state row's colSpan). */
export const QCODE_COLUMNS = 9;

/** Buttons of the selection bar, in this order: one primary (blue), the others dark, delete last. */
export const selectionButton = {
  primary: 'px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold inline-flex items-center gap-1.5',
  secondary: 'px-3 py-1.5 rounded-lg bg-slate-800 dark:bg-slate-100 hover:bg-slate-700 dark:hover:bg-slate-200 font-semibold inline-flex items-center gap-1.5',
  danger: 'px-3 py-1.5 rounded-lg text-rose-300 dark:text-rose-700 hover:bg-rose-950/60 dark:hover:bg-rose-50 font-semibold inline-flex items-center gap-1.5',
};

/** The floating bar while rows are selected: count, the screen's actions, Clear. */
export const SelectionBar: React.FC<{ count: number; onClear: () => void; children: React.ReactNode }> = ({ count, onClear, children }) => {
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

/** Table or large images. */
export const ViewTypeToggle: React.FC<{ value: 'table' | 'images'; onChange: (v: 'table' | 'images') => void }> = ({ value, onChange }) => {
  const { t } = useLanguage();
  return (
    <span className="ml-auto inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5" role="group" aria-label={t('qcode.grid.viewType', 'View')}>
      {([['table', Rows3, t('qcode.grid.viewTable', 'Table')], ['images', LayoutGrid, t('qcode.grid.viewImages', 'Large images')]] as const).map(([id, Icon, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold ${value === id ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'}`}
        >
          <Icon className="w-3.5 h-3.5" /> {label}
        </button>
      ))}
    </span>
  );
};

/** Page navigation under the results: rows shown, previous / next, jump to a page, page size. */
export const Pager: React.FC<{
  page: number;
  pageCount: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
}> = ({ page, pageCount, pageSize, total, onPage, onPageSize }) => {
  const from = page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  const btn = 'p-1 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800';
  return (
    <nav className="flex items-center justify-between gap-3 flex-wrap px-3 py-2 border-t border-slate-100 dark:border-slate-800 text-xs" aria-label="Pages">
      <span className="text-slate-500 dark:text-slate-400">
        Rows <b className="text-slate-800 dark:text-slate-200">{from.toLocaleString()}–{to.toLocaleString()}</b> of {total.toLocaleString()}
      </span>
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={() => onPage(0)} disabled={page === 0} aria-label="First page" className={btn}>
          <ChevronsLeft className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={() => onPage(page - 1)} disabled={page === 0} aria-label="Previous page" className={btn}>
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <span className="text-slate-500 dark:text-slate-400">Page</span>
        <input
          type="number"
          aria-label="Page number"
          min={1}
          max={pageCount}
          value={page + 1}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n)) onPage(Math.min(pageCount, Math.max(1, Math.trunc(n))) - 1);
          }}
          className="w-14 px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-center font-mono"
        />
        <span className="text-slate-500 dark:text-slate-400">of {pageCount.toLocaleString()}</span>
        <button type="button" onClick={() => onPage(page + 1)} disabled={page >= pageCount - 1} aria-label="Next page" className={btn}>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={() => onPage(pageCount - 1)} disabled={page >= pageCount - 1} aria-label="Last page" className={btn}>
          <ChevronsRight className="w-3.5 h-3.5" />
        </button>
      </div>
      <label className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
        Rows per page
        <select
          value={pageSize}
          onChange={(e) => onPageSize(Number(e.target.value))}
          aria-label="Rows per page"
          className="px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
        >
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </nav>
  );
};
