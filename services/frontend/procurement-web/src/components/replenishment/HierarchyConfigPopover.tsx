import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ListTree, RotateCcw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { buttonClass } from '../common/Drawer';
import {
  DEFAULT_HIERARCHY_CONFIG,
  HIERARCHY_LEVELS,
  type HierarchyConfig,
  type HierarchyLevel,
} from '../../utils/replenishmentGrouping';

interface HierarchyConfigPopoverProps {
  config: HierarchyConfig;
  onChange: (next: HierarchyConfig) => void;
  teamFiltered?: boolean;
  processFiltered?: boolean;
}

/**
 * Popover button beside the Table | Tree switch allowing users to toggle and reorder the
 * hierarchy levels used in Tree view. Levels hidden by an active Team / Process filter are
 * marked clearly while preserving the user's saved configuration.
 */
export const HierarchyConfigPopover: React.FC<HierarchyConfigPopoverProps> = ({
  config,
  onChange,
  teamFiltered = false,
  processFiltered = false,
}) => {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const order: HierarchyLevel[] = [
    ...config.order,
    ...HIERARCHY_LEVELS.filter((l) => !config.order.includes(l)),
  ];
  const enabledSet = new Set(config.enabled);

  const toggle = (level: HierarchyLevel) => {
    const next = new Set(enabledSet);
    if (next.has(level)) next.delete(level);
    else next.add(level);
    onChange({ order, enabled: order.filter((l) => next.has(l)) });
  };

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    onChange({ order: next, enabled: next.filter((l) => enabledSet.has(l)) });
  };

  const isFilteredOut = (level: HierarchyLevel) =>
    (level === 'team' && teamFiltered) || (level === 'process' && processFiltered);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`${buttonClass.secondary} !py-1`}
        title={t('suggestions.hierarchyMenu.tip')}
      >
        <ListTree className="w-3.5 h-3.5" />
        <span>{t('suggestions.hierarchyMenu.button')}</span>
        <ChevronDown className="w-3.5 h-3.5" />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={t('suggestions.hierarchyMenu.dialog')}
          className="absolute right-0 top-full mt-1 z-30 w-64 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-lg p-2.5 space-y-1.5 text-xs"
        >
          <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-700">
            <span className="font-bold text-slate-700 dark:text-slate-200">{t('suggestions.hierarchyMenu.title')}</span>
            <button
              type="button"
              onClick={() => onChange({ order: [...DEFAULT_HIERARCHY_CONFIG.order], enabled: [...DEFAULT_HIERARCHY_CONFIG.enabled] })}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 rounded px-1"
            >
              <RotateCcw className="w-3 h-3" /> {t('common.reset')}
            </button>
          </div>
          <ul className="space-y-1">
            {order.map((level, idx) => {
              const filteredOut = isFilteredOut(level);
              const checked = enabledSet.has(level);
              return (
                <li
                  key={level}
                  className={`flex items-center gap-1.5 px-1.5 py-1 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700/60 ${
                    filteredOut ? 'opacity-55' : ''
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(level)}
                    aria-label={t(`suggestions.hierarchy.${level}`)}
                  />
                  <span className="flex-1 truncate font-medium text-slate-800 dark:text-slate-100">
                    {t(`suggestions.hierarchy.${level}`)}
                    {filteredOut && <span className="ml-1 text-[10px] font-normal text-slate-500 dark:text-slate-400">{t('suggestions.hierarchyMenu.filtered')}</span>}
                  </span>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => move(idx, -1)}
                    aria-label={t('suggestions.hierarchyMenu.up', { level: t(`suggestions.hierarchy.${level}`) })}
                    className="p-0.5 rounded text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 disabled:opacity-30 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === order.length - 1}
                    onClick={() => move(idx, 1)}
                    aria-label={t('suggestions.hierarchyMenu.down', { level: t(`suggestions.hierarchy.${level}`) })}
                    className="p-0.5 rounded text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 disabled:opacity-30 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="pt-1 border-t border-slate-100 dark:border-slate-700 text-[10px] text-slate-500 dark:text-slate-400">
            {t('suggestions.hierarchyMenu.hint')}
          </p>
        </div>
      )}
    </div>
  );
};
