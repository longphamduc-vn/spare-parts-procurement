import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export interface ConfirmOptions {
  title: string;
  /** What the action does, e.g. "Delete reason MC?". */
  message?: string;
  /** Where the record is used, listed under the message. */
  details?: string[];
  confirmLabel?: string;
  /** Red confirm button (delete, deactivate). */
  danger?: boolean;
}

type Ask = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Ask | null>(null);

const ConfirmDialog: React.FC<{ open: ConfirmOptions; close: (ok: boolean) => void }> = ({ open, close }) => {
  const { t } = useLanguage();
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" onKeyDown={(e) => e.key === 'Escape' && close(false)}>
      <div role="alertdialog" aria-modal="true" aria-label={open.title} className="bg-surface dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-3 text-xs">
        <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-2">
          {open.danger && <AlertTriangle className="w-4 h-4 text-rose-500" />}
          {open.title}
        </h3>
        {open.message && <p className="text-slate-600 dark:text-slate-300">{open.message}</p>}
        {open.details && open.details.length > 0 && (
          <ul className="list-disc pl-5 text-slate-500 dark:text-slate-400 space-y-0.5">
            {open.details.map((d) => <li key={d}>{d}</li>)}
          </ul>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={() => close(false)} className="px-4 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-300">
            {t('common.cancel')}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => close(true)}
            className={`px-4 py-1.5 rounded-xl font-bold text-white ${open.danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-blue-600 hover:bg-blue-700'}`}
          >
            {open.confirmLabel ?? 'OK'}
          </button>
        </div>
      </div>
    </div>
  );
};

/** One in-app confirm dialog for the whole app (instead of the browser's window.confirm). */
export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [open, setOpen] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const ask = useCallback<Ask>((options) => {
    resolver.current?.(false);
    setOpen(options);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOpen(null);
  };

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      {open && <ConfirmDialog open={open} close={close} />}
    </ConfirmContext.Provider>
  );
};

/** Ask before an action; outside the provider (component tests) the browser's confirm. */
export function useConfirm(): Ask {
  const ask = useContext(ConfirmContext);
  return ask ?? (async (o) => window.confirm([o.title, o.message, ...(o.details ?? [])].filter(Boolean).join('\n')));
}
