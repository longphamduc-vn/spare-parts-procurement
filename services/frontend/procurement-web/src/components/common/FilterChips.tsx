import React from 'react';

export interface FilterChip<T extends string> {
  id: T;
  label: string;
  /** Left out: the chip shows no count (groups, not filters). */
  count?: number;
  title?: string;
}

/** The quick filter row of a list (one chip active, each with its count when given), as in Part lookup. */
export function FilterChips<T extends string>({
  chips,
  active,
  onChange,
  ariaLabel,
}: {
  chips: FilterChip<T>[];
  active: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div role="group" aria-label={ariaLabel} className="contents">
      {chips.map((c) => (
        <button
          key={c.id}
          type="button"
          data-filter-chip={c.id}
          aria-pressed={active === c.id}
          title={c.title}
          onClick={() => onChange(c.id)}
          className={`px-2.5 py-1 rounded-full font-semibold transition-colors ${
            active === c.id
              ? 'bg-blue-600 text-white'
              : `bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 ${
                  c.count === 0 ? 'opacity-45 hover:opacity-100' : ''
                }`
          }`}
        >
          {c.label}
          {c.count !== undefined && <span className="tabular-nums opacity-80"> {c.count}</span>}
        </button>
      ))}
    </div>
  );
}
