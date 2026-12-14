import React from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { Tabs, type TabDef } from './Tabs';

export interface PageToolbarProps<T extends string> {
  tabs: TabDef<T>[];
  active: T;
  /** Optional for a page with a single tab. */
  onChange?: (id: T) => void;
  ariaLabel?: string;
  /** "x of y items", first on the right. */
  count?: React.ReactNode;
  /** Spinner before the count while the rows load. */
  loading?: boolean;
  /** Shows the Reset link after the count. */
  onReset?: () => void;
  /** The page's buttons after Reset: at most one primary, then secondary ones. */
  actions?: React.ReactNode;
  /** 0–100: a thin progress line over the bottom border; undefined hides it. */
  progress?: number;
}

const noop = () => undefined;

/**
 * A page's tab line (Part lookup, Registration): tabs left; count, Reset and actions right.
 * The progress lies on the line itself, so the page does not shift while a job runs.
 */
export function PageToolbar<T extends string>({ tabs, active, onChange = noop, ariaLabel, count, loading, onReset, actions, progress }: PageToolbarProps<T>) {
  const { t } = useLanguage();
  return (
    <div className="relative">
      <Tabs
        tabs={tabs}
        active={active}
        onChange={onChange}
        ariaLabel={ariaLabel}
        actions={
          <>
            {count !== undefined && (
              <span className="text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                {loading && <Loader2 className="w-3.5 h-3.5 inline animate-spin mr-1 text-blue-600" />}
                {count}
              </span>
            )}
            {onReset && (
              <button type="button" onClick={onReset} className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:underline">
                <RotateCcw className="w-3 h-3" /> {t('common.reset')}
              </button>
            )}
            {actions}
          </>
        }
      />
      {progress !== undefined && (
        <div className="absolute inset-x-0 bottom-0 h-0.5 bg-slate-100 dark:bg-slate-800" role="progressbar" aria-valuenow={progress}>
          <div className="h-full bg-blue-600 transition-all" style={{ width: `${progress}%` }} />
        </div>
      )}
    </div>
  );
}
