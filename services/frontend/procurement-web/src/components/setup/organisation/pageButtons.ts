/** Toolbar buttons of the Settings pages (frontend-ui.md, until common/Button exists): one primary, the rest secondary. */
export const pageButton = {
  primary: 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50',
  secondary:
    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50',
} as const;
