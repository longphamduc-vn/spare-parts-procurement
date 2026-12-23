import React from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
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
          <input type="checkbox" checked={allSelected} onChange={onToggleAll} aria-label={t('common.selectAll')} />
        </th>
        {col(keys.code, t('qcode.colQCode', 'Q-Code'), 'w-32', 'left', t('qcode.colQCodeTip'))}
        {col(keys.description, t('qcode.colDescription', 'Description'), 'min-w-[240px]', 'left', t('qcode.colDescriptionTip'))}
        {afterDescription}
        {col(keys.verdict, labels.colVerdict, 'w-36')}
        {col(keys.stock, t('qcode.colStock'), 'w-24', 'right', t('qcode.colStockTip', { note: labels.stockNote }))}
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

/** Page navigation under the results: rows shown, previous / next, jump to a page, page size. */
export const Pager: React.FC<{
  page: number;
  pageCount: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
}> = ({ page, pageCount, pageSize, total, onPage, onPageSize }) => {
  const { t } = useLanguage();
  const from = page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  const btn = 'p-1 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800';
  return (
    <nav className="flex items-center justify-between gap-3 flex-wrap px-3 py-2 border-t border-slate-100 dark:border-slate-800 text-xs" aria-label={t('common.pager.label')}>
      <span className="text-slate-500 dark:text-slate-400">
        {t('common.pager.rows', { from: from.toLocaleString(), to: to.toLocaleString(), total: total.toLocaleString() })}
      </span>
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={() => onPage(0)} disabled={page === 0} aria-label={t('common.pager.first')} className={btn}>
          <ChevronsLeft className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={() => onPage(page - 1)} disabled={page === 0} aria-label={t('common.pager.previous')} className={btn}>
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <span className="text-slate-500 dark:text-slate-400">{t('common.pager.page')}</span>
        <input
          type="number"
          aria-label={t('common.pager.pageNumber')}
          min={1}
          max={pageCount}
          value={page + 1}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n)) onPage(Math.min(pageCount, Math.max(1, Math.trunc(n))) - 1);
          }}
          className="w-14 px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-center font-mono"
        />
        <span className="text-slate-500 dark:text-slate-400">{t('common.pager.of', { n: pageCount.toLocaleString() })}</span>
        <button type="button" onClick={() => onPage(page + 1)} disabled={page >= pageCount - 1} aria-label={t('common.pager.next')} className={btn}>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={() => onPage(pageCount - 1)} disabled={page >= pageCount - 1} aria-label={t('common.pager.last')} className={btn}>
          <ChevronsRight className="w-3.5 h-3.5" />
        </button>
      </div>
      <label className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
        {t('common.pager.pageSize')}
        <select
          value={pageSize}
          onChange={(e) => onPageSize(Number(e.target.value))}
          aria-label={t('common.pager.pageSize')}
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
