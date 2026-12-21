import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { buttonClass } from './Drawer';

export interface ModalProps {
  /** Whether the modal is rendered. Defaults to true when controlled by conditional rendering. */
  open?: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  footer?: React.ReactNode;
  /** Tailwind max-width class, e.g. `max-w-lg`, `max-w-5xl`. */
  width?: string;
  /** z-index class: `z-50` for normal modals, `z-[60]` when opened over a Drawer. */
  zClass?: string;
  /** Close when clicking the dim backdrop. Set false for forms with unsaved input. */
  closeOnBackdrop?: boolean;
  /** Accessible label override when `title` is not a plain string. */
  ariaLabel?: string;
  /** Optional class override for the scrolling body container. */
  bodyClassName?: string;
  children: React.ReactNode;
}

/** Shared centered dialog shell with Escape handling, ARIA attributes, fixed header/footer, and dim/dark surfaces. */
export const Modal: React.FC<ModalProps> = ({
  open = true,
  onClose,
  title,
  subtitle,
  icon,
  footer,
  width = 'max-w-lg',
  zClass = 'z-50',
  closeOnBackdrop = true,
  ariaLabel,
  bodyClassName = 'p-5',
  children,
}) => {
  const { t } = useLanguage();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const label = ariaLabel ?? (typeof title === 'string' ? title : undefined);

  return (
    <div
      className={`fixed inset-0 ${zClass} flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn`}
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        className={`bg-surface dark:bg-slate-900 rounded-2xl ${width} w-full max-h-[92vh] flex flex-col border border-slate-200 dark:border-slate-800 shadow-2xl text-xs`}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              {icon && <span className="shrink-0">{icon}</span>}
              <span className="truncate">{title}</span>
            </h2>
            {subtitle && <p className="mt-0.5 text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label={t('common.close')} className={`${buttonClass.ghost} shrink-0`}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className={`flex-1 overflow-auto ${bodyClassName}`}>{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
