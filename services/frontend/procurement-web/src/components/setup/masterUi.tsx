import React from 'react';
import { useLanguage } from '../../context/LanguageContext';

export const chipClass = (on: boolean) =>
  `px-2 py-1 rounded-md text-[11px] font-semibold border ${on
    ? 'bg-blue-600 text-white border-blue-600'
    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
  } disabled:opacity-40 disabled:cursor-not-allowed`;

const PILL = 'px-2 py-0.5 rounded-full text-[10px] font-semibold';

/** State of a master record row: deleted (until saved), active or inactive. */
export const StatusPill: React.FC<{ active: boolean; deleted: boolean }> = ({ active, deleted }) => {
  const { t } = useLanguage();
  if (deleted) return <span className={`${PILL} bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300`}>{t('common.deleted')}</span>;
  return active ? (
    <span className={`${PILL} bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300`}>{t('common.active')}</span>
  ) : (
    <span className={`${PILL} bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400`}>{t('common.inactive')}</span>
  );
};

/** Small grey tags for a list of codes in a table cell. */
/** Grey tags; `labelOf` shows a name in place of each code (then not in monospace). */
export const CodeTags: React.FC<{ codes: readonly string[]; max?: number; empty?: string; labelOf?: (code: string) => string }> = ({
  codes, max = 6, empty = '—', labelOf,
}) => {
  if (!codes.length) return <span className="text-slate-500 dark:text-slate-400">{empty}</span>;
  const shown = codes.slice(0, max);
  const label = labelOf ?? ((c: string) => c);
  return (
    <div className="flex flex-wrap gap-1" title={codes.map(label).join(', ')}>
      {shown.map((c) => (
        <span key={c} className={`px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300${labelOf ? '' : ' font-mono'}`}>
          {label(c)}
        </span>
      ))}
      {codes.length > max && <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">+{codes.length - max}</span>}
    </div>
  );
};

export const FieldError: React.FC<{ errors: readonly string[] }> = ({ errors }) =>
  errors.length ? (
    <ul className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[11px] space-y-0.5">
      {errors.map((e) => (
        <li key={e}>{e}</li>
      ))}
    </ul>
  ) : null;
