import React from 'react';
import { Search, X } from 'lucide-react';

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'className'>;

/** Search box over rows already loaded (Part lookup, Suggestions): magnifier, text, clear button. */
export const FindInput: React.FC<
  InputProps & {
    value: string;
    onChange: (value: string) => void;
    /** Defaults to emptying the text; screens that apply on Enter also reset their filter here. */
    onClear?: () => void;
    clearLabel: string;
    /** Width and placement of the box. */
    className?: string;
    tour?: string;
  }
> = ({ value, onChange, onClear, clearLabel, className = 'w-full sm:w-96', tour, ...input }) => (
  <div className={`relative ${className}`} data-tour={tour}>
    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
    <input
      {...input}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 outline-none disabled:opacity-50"
    />
    {value && (
      <button
        type="button"
        onClick={() => (onClear ? onClear() : onChange(''))}
        aria-label={clearLabel}
        title={clearLabel}
        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400"
      >
        <X className="w-3 h-3" />
      </button>
    )}
  </div>
);
