import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

interface ToastOptions {
  tone?: 'success' | 'warning';
  /** Shows an Undo button that calls this and closes the toast. */
  undo?: () => void;
  action?: { label: string; onClick: () => void };
}

interface ToastState extends ToastOptions {
  id: number;
  message: string;
}

const ToastContext = createContext<((message: string, options?: ToastOptions) => void) | null>(null);

const TOAST_MS = 5000;

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useLanguage();
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const nextId = useRef(0);

  const notify = useCallback((message: string, options: ToastOptions = {}) => {
    nextId.current += 1;
    setToast({ id: nextId.current, message, ...options });
  }, []);

  useEffect(() => {
    if (!toast) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer.current);
  }, [toast]);

  const close = () => setToast(null);
  const warning = toast?.tone === 'warning';

  return (
    <ToastContext.Provider value={notify}>
      {children}
      {toast && (
        <div
          key={toast.id}
          role="status"
          className={`fixed bottom-6 right-6 z-[70] max-w-md flex items-center gap-3 px-4 py-3 rounded-2xl shadow-2xl border text-xs animate-fadeIn ${
            warning
              ? 'bg-amber-50 dark:bg-amber-950 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100'
              : 'bg-slate-900 dark:bg-white border-slate-700 dark:border-slate-200 text-white dark:text-slate-900'
          }`}
        >
          {warning ? (
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 dark:text-amber-400" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
          )}
          <span className="font-semibold">{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                toast.action?.onClick();
                close();
              }}
              className="font-bold text-blue-400 dark:text-blue-600 hover:underline shrink-0"
            >
              {toast.action.label}
            </button>
          )}
          {toast.undo && (
            <button
              type="button"
              onClick={() => {
                toast.undo?.();
                close();
              }}
              className="font-bold text-blue-400 dark:text-blue-600 hover:underline shrink-0"
            >
              {t('common.undo')}
            </button>
          )}
          <button type="button" onClick={close} aria-label={t('common.dismiss')} className="opacity-60 hover:opacity-100 shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </ToastContext.Provider>
  );
};

export function useToast() {
  const notify = useContext(ToastContext);
  if (!notify) throw new Error('useToast must be used inside ToastProvider');
  return notify;
}
