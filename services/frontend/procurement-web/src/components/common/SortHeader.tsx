import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';
export interface SortState<F extends string> {
  field: F | null;
  direction: SortDirection;
}

/** A click cycles: first direction (descending for numbers) -> the other one -> unsorted. */
export function nextSort<F extends string>(current: SortState<F>, field: F, descFirst: boolean): SortState<F> {
  const first: SortDirection = descFirst ? 'desc' : 'asc';
  if (current.field !== field) return { field, direction: first };
  if (current.direction === first) return { field, direction: first === 'asc' ? 'desc' : 'asc' };
  return { field: null, direction: first };
}

/** A sortable table column title, as in Part lookup. */
export function SortHeader<F extends string>({
  field,
  label,
  sort,
  onSort,
  className = '',
  align = 'left',
  title,
}: {
  field: F;
  label: string;
  sort: SortState<F>;
  onSort: (field: F) => void;
  className?: string;
  align?: 'left' | 'right' | 'center';
  title?: string;
}) {
  const active = sort.field === field;
  const Icon = !active ? ArrowUpDown : sort.direction === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      onClick={() => onSort(field)}
      aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      title={title}
      className={`py-2.5 px-3 cursor-pointer select-none group hover:bg-slate-100 dark:hover:bg-slate-800 ${className}`}
    >
      {/* Right-aligned titles put the sort icon first, so the title ends where the numbers end. */}
      <div className={`flex items-center gap-1 ${align === 'right' ? 'flex-row-reverse' : align === 'center' ? 'justify-center' : ''}`}>
        <span>{label}</span>
        <Icon
          className={`w-3 h-3 shrink-0 ${
            active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100'
          }`}
        />
      </div>
    </th>
  );
}
