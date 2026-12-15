import React from 'react';

/**
 * The filter card of a list page (search, selects, checkboxes), as on Suggestions. A select or input
 * built on `inputClass` takes an important width (`!w-48`): a plain `w-48` loses to its `w-full`.
 */
export const FilterBar: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <section className="bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm flex items-center gap-x-4 gap-y-2 flex-wrap text-xs">
    {children}
  </section>
);

/** The strip at the top of a table card that holds its quick filter chips. */
export const ChipStrip: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 text-xs">
    {children}
  </div>
);
