import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export interface Column<T> {
  key: string;
  header: React.ReactNode;
  /** Plain value used to sort, filter and search. Columns without it are display-only. */
  value?: (row: T) => string | number | null | undefined;
  /** Cell content; defaults to the value. */
  render?: (row: T) => React.ReactNode;
  /** Defaults to true when `value` is set. */
  sortable?: boolean;
  /** Show a drop-down filter with the distinct values of this column. */
  filterable?: boolean;
  /** Values of a list column (e.g. processes of a line), for filtering by any of them. */
  values?: (row: T) => readonly string[];
  align?: 'left' | 'right' | 'center';
  className?: string;
}

export interface DataTableProps<T> {
  rows: readonly T[];
  columns: readonly Column<T>[];
  rowKey: (row: T) => string;
  /** Accessible name of the table; also used in the search box label. */
  ariaLabel: string;
  searchPlaceholder?: string;
  pageSize?: number;
  /** Buttons shown on the right of the toolbar. */
  toolbar?: React.ReactNode;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string;
  selection?: { selected: ReadonlySet<string>; onChange: (next: Set<string>) => void };
  emptyText?: string;
  initialSort?: { key: string; dir: 'asc' | 'desc' };
}

const ALL = '__all__';

function compare(a: string | number | null | undefined, b: string | number | null | undefined): number {
  if (a === b) return 0;
  if (a === null || a === undefined || a === '') return 1;
  if (b === null || b === undefined || b === '') return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Shared list table for master data and other plain lists: search, sort,
 * per-column filters, optional row selection and paging.
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  ariaLabel,
  searchPlaceholder,
  pageSize = 50,
  toolbar,
  onRowClick,
  rowClassName,
  selection,
  emptyText,
  initialSort,
}: DataTableProps<T>) {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(initialSort);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);

  const filterColumns = columns.filter((c) => c.filterable && (c.value || c.values));
  const filterOptions = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const c of filterColumns) {
      const set = new Set<string>();
      for (const r of rows) {
        if (c.values) c.values(r).forEach((v) => set.add(v));
        else {
          const v = c.value!(r);
          if (v !== null && v !== undefined && v !== '') set.add(String(v));
        }
      }
      out[c.key] = [...set].sort((a, b) => compare(a, b));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, columns]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = rows.filter((r) => {
      for (const c of filterColumns) {
        const f = filters[c.key];
        if (!f || f === ALL) continue;
        if (c.values ? !c.values(r).includes(f) : String(c.value!(r) ?? '') !== f) return false;
      }
      if (!q) return true;
      return columns.some((c) => {
        const vs = c.values ? c.values(r) : c.value ? [c.value(r)] : [];
        return vs.some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(q));
      });
    });
    const sortCol = sort && columns.find((c) => c.key === sort.key);
    if (sortCol?.value) {
      const dir = sort!.dir === 'asc' ? 1 : -1;
      list = [...list].sort((a, b) => dir * compare(sortCol.value!(a), sortCol.value!(b)));
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, columns, query, filters, sort]);

  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  useEffect(() => setPage(0), [query, filters, sort]);
  const current = Math.min(page, pages - 1);
  const pageRows = visible.slice(current * pageSize, (current + 1) * pageSize);

  const toggleSort = (key: string) =>
    setSort((s) => (s?.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : undefined));

  const visibleKeys = visible.map(rowKey);
  const allSelected = selection && visibleKeys.length > 0 && visibleKeys.every((k) => selection.selected.has(k));
  const toggleAll = () => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (allSelected) visibleKeys.forEach((k) => next.delete(k));
    else visibleKeys.forEach((k) => next.add(k));
    selection.onChange(next);
  };
  const toggleOne = (k: string) => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    selection.onChange(next);
  };

  const align = (c: Column<T>) => (c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : 'text-left');
  const selectClass =
    'px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none';

  return (
    <div className="bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm">
      <div className="flex flex-wrap items-center gap-2 p-3 border-b border-slate-100 dark:border-slate-800">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder ?? t('common.table.searchPlaceholder')}
            aria-label={t('common.table.search', { name: ariaLabel })}
            className={`${selectClass} w-full pl-8`}
          />
        </div>
        {filterColumns.map((c) => (
          <select
            key={c.key}
            value={filters[c.key] ?? ALL}
            onChange={(e) => setFilters((f) => ({ ...f, [c.key]: e.target.value }))}
            aria-label={t('common.table.filter', { name: typeof c.header === 'string' ? c.header : c.key })}
            className={selectClass}
          >
            <option value={ALL}>{typeof c.header === 'string' ? c.header : c.key}: all</option>
            {filterOptions[c.key]?.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        ))}
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          {visible.length === rows.length ? `${rows.length} rows` : `${visible.length} of ${rows.length}`}
          {selection && selection.selected.size > 0 && ` · ${selection.selected.size} selected`}
        </span>
        {toolbar && <div className="ml-auto flex flex-wrap items-center gap-2">{toolbar}</div>}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs" aria-label={ariaLabel}>
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <tr>
              {selection && (
                <th className="w-8 px-3 py-2">
                  <input type="checkbox" checked={Boolean(allSelected)} onChange={toggleAll} aria-label={t('common.table.selectAll', { name: ariaLabel })} />
                </th>
              )}
              {columns.map((c) => {
                const sortable = c.sortable ?? Boolean(c.value);
                const active = sort?.key === c.key;
                return (
                  <th key={c.key} className={`px-3 py-2 font-bold whitespace-nowrap ${align(c)} ${c.className ?? ''}`} aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {sortable ? (
                      <button type="button" onClick={() => toggleSort(c.key)} className="inline-flex items-center gap-1 uppercase hover:text-slate-800 dark:hover:text-slate-200">
                        {c.header}
                        {active && (sort!.dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {pageRows.length === 0 && (
              <tr>
                <td colSpan={columns.length + (selection ? 1 : 0)} className="px-3 py-8 text-center text-slate-500 dark:text-slate-400">
                  {emptyText ?? t('common.table.empty')}
                </td>
              </tr>
            )}
            {pageRows.map((r) => {
              const k = rowKey(r);
              return (
                <tr
                  key={k}
                  onClick={onRowClick ? () => onRowClick(r) : undefined}
                  className={`${onRowClick ? 'cursor-pointer' : ''} hover:bg-slate-50 dark:hover:bg-slate-800/40 ${rowClassName?.(r) ?? ''}`}
                >
                  {selection && (
                    <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={selection.selected.has(k)} onChange={() => toggleOne(k)} aria-label={t('common.table.select', { name: k })} />
                    </td>
                  )}
                  {columns.map((c) => (
                    <td key={c.key} className={`px-3 py-2 align-top ${align(c)} ${c.className ?? ''}`}>
                      {c.render ? c.render(r) : c.value ? (c.value(r) ?? '—') : null}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 px-3 py-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            {t('common.table.range', { from: current * pageSize + 1, to: Math.min((current + 1) * pageSize, visible.length), total: visible.length })}
          </span>
          <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)} aria-label={t('common.table.prev')} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button type="button" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} aria-label={t('common.table.next')} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
