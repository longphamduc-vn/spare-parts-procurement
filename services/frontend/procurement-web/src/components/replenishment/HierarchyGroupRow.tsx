import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { HierarchyGroupNode } from '../../utils/replenishmentGrouping';

const DEPTH_PAD = ['pl-3', 'pl-7', 'pl-11', 'pl-14', 'pl-16', 'pl-20'] as const;

const DEPTH_BG = [
  'bg-slate-100/90 dark:bg-slate-800/80 font-bold text-slate-900 dark:text-slate-100',
  'bg-slate-50/90 dark:bg-slate-800/50 font-semibold text-slate-800 dark:text-slate-200',
  'bg-slate-50/60 dark:bg-slate-900/60 font-semibold text-slate-700 dark:text-slate-300',
  'bg-surface dark:bg-slate-900/40 font-medium text-slate-700 dark:text-slate-300',
  'bg-surface dark:bg-slate-900/30 text-slate-600 dark:text-slate-300',
  'bg-surface dark:bg-slate-900/20 text-slate-600 dark:text-slate-400',
] as const;

export function HierarchyGroupRow<T>({
  node,
  collapsed,
  colSpan,
  onToggle,
}: {
  node: HierarchyGroupNode<T>;
  collapsed: boolean;
  colSpan: number;
  onToggle: (key: string) => void;
}) {
  const { t } = useLanguage();
  const pad = DEPTH_PAD[node.depth] ?? 'pl-20';
  const bg = DEPTH_BG[node.depth] ?? DEPTH_BG[5];
  const segments = node.segments ?? [{ level: node.level, label: node.label }];

  return (
    <tr
      onClick={() => onToggle(node.key)}
      className={`cursor-pointer select-none border-b border-slate-200/70 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors ${bg}`}
    >
      <td colSpan={colSpan} className={`py-1.5 pr-3 ${pad} text-xs`}>
        <div className="flex items-center gap-1.5 flex-wrap">
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          )}
          {segments.map((seg, i) => (
            <React.Fragment key={`${seg.level}-${i}`}>
              {i > 0 && <span className="text-slate-500 dark:text-slate-400">›</span>}
              <span className="inline-flex items-baseline gap-1 max-w-[260px]">
                <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold shrink-0">
                  {t(`suggestions.hierarchy.${seg.level}`)}
                </span>
                <span className="truncate" title={seg.label}>{seg.label}</span>
              </span>
            </React.Fragment>
          ))}
          <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300">
            {node.count}
          </span>
        </div>
      </td>
    </tr>
  );
}
