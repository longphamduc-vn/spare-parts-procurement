import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { buttonClass } from './Drawer';

export interface MenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  /** Why the item is disabled. */
  title?: string;
}

/**
 * A secondary toolbar button that opens a short list of related actions (Excel: export, template,
 * import), so a toolbar keeps few buttons with their full names. Closes on a pick, a click outside
 * or Escape.
 */
export const MenuButton: React.FC<{
  label: string;
  icon?: React.ReactNode;
  items: readonly MenuItem[];
  /** Target of a guide step (`data-tour`). */
  tour?: string;
}> = ({ label, icon, items, tour }) => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <div ref={box} className="relative" data-tour={tour}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`${buttonClass.secondary} whitespace-nowrap`}>
        {icon} {label} <ChevronDown className="w-3.5 h-3.5" />
      </button>
      {open && (
        <div role="menu" aria-label={label} className="absolute right-0 top-full mt-1 z-20 min-w-[12rem] py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              title={item.title}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 focus:outline-none focus-visible:bg-slate-100 dark:focus-visible:bg-slate-700 disabled:opacity-50 disabled:hover:bg-transparent"
            >
              {item.icon} {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
