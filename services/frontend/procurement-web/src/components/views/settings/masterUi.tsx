import { usePersistentState } from '../../../hooks/usePersistentState';
import { useLanguage } from '../../../context/LanguageContext';
import React from 'react';

export const chipClass = (on: boolean) =>
  `px-2 py-1 rounded-md text-[11px] font-semibold border ${on
    ? 'bg-blue-600 text-white border-blue-600'
    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
  } disabled:opacity-40 disabled:cursor-not-allowed`;

/** Toggle chips for picking several master records (processes of a line, lines of a team, ...). */
export const ChipMultiSelect: React.FC<{
  options: readonly { value: string; label?: string; hint?: string }[];
  value: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  label: string;
}> = ({ options, value, onChange, disabled, label }) => (
  <div className="space-y-1" role="group" aria-label={label}>
    <div className="flex flex-wrap gap-1">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            title={o.hint}
            onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
            className={chipClass(on)}
          >
            {o.label ?? o.value}
          </button>
        );
      })}
      {options.length === 0 && <span className="text-[11px] text-slate-500 dark:text-slate-400">Nothing to choose from</span>}
    </div>
    {!disabled && options.length > 1 && (
      <div className="flex gap-3 text-[10px]">
        <button type="button" onClick={() => onChange(options.map((o) => o.value))} className="text-indigo-600 hover:underline">
          All
        </button>
        <button type="button" onClick={() => onChange([])} className="text-slate-500 hover:underline dark:text-slate-400">
          Clear
        </button>
        <span className="text-slate-500 dark:text-slate-400">{value.length} selected</span>
      </div>
    )}
  </div>
);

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

export const ActiveBadge: React.FC<{ active: boolean }> = ({ active }) => (
  <span
    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${active ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
      }`}
  >
    {active ? 'Active' : 'Inactive'}
  </span>
);

export const FieldError: React.FC<{ errors: readonly string[] }> = ({ errors }) =>
  errors.length ? (
    <ul className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[11px] space-y-0.5">
      {errors.map((e) => (
        <li key={e}>{e}</li>
      ))}
    </ul>
  ) : null;

export type MasterView = 'list' | 'grid';

/** List (with the detail drawer) or Excel-like grid; remembered in this browser. */
export function useMasterView() {
  const [view, setView] = usePersistentState<MasterView>('ops_settings_master_view', 'list', { raw: true });
  return [view, setView] as const;
}

export const ViewSwitch: React.FC<{ view: MasterView; onChange: (v: MasterView) => void }> = ({ view, onChange }) => {
  const { t } = useLanguage();
  return (
    <div role="group" aria-label="View" className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-xs">
      {(
        [
          ['list', t('settings.viewList', 'List')],
          ['grid', t('settings.viewGrid', 'Spreadsheet')],
        ] as const
      ).map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          onClick={() => onChange(v)}
          className={`px-3 py-1.5 font-semibold ${view === v ? 'bg-blue-600 text-white' : 'bg-surface dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
};

/** Team id made from its code: capitals, digits and _. */
export function teamIdFromCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
}
