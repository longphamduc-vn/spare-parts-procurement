import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ListTree, RotateCcw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { usePersistentState } from '../../hooks/usePersistentState';
import {
  buildGenericTree,
  flattenGenericTree,
  resolveActiveLevels,
  type FlattenedGenericItem,
  type GenericGroupNode,
  type GenericHierarchyConfig,
} from '../../utils/tableGrouping';
import { buttonClass } from './Drawer';
import { OrgViewSwitch, type OrgView } from '../setup/organisation/orgUi';

export interface HierarchyLevelOption<L extends string> {
  id: L;
  label: string;
  hidden?: boolean;
}

function toggled<K>(set: ReadonlySet<K>, key: K): Set<K> {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** Hook managing Table | Tree view, persisted custom hierarchy config, and collapsed group keys. */
export function useTableHierarchy<L extends string>(
  storageKey: string,
  allLevels: readonly L[],
  defaultEnabled: readonly L[] = allLevels,
  defaultView: OrgView = 'table',
  hidden: readonly L[] = [],
) {
  // The first levels given are the default; later renders do not change it.
  const [defaultConfig] = useState<GenericHierarchyConfig<L>>(() => ({ order: [...allLevels], enabled: [...defaultEnabled] }));
  const [view, setView] = usePersistentState<OrgView>(`${storageKey}:view`, defaultView);
  const [config, setConfig] = usePersistentState<GenericHierarchyConfig<L>>(`${storageKey}:config`, defaultConfig);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());

  // Keyed by content: callers pass a new array each render.
  const hiddenKey = hidden.join(',');
  const hiddenSet = useMemo(() => new Set(hiddenKey ? (hiddenKey.split(',') as L[]) : []), [hiddenKey]);
  const activeLevels = useMemo(
    () => resolveActiveLevels(allLevels, config, hiddenSet),
    [allLevels, config, hiddenSet],
  );
  const toggleGroup = useCallback((key: string) => setCollapsed((prev) => toggled(prev, key)), []);
  const resetConfig = useCallback(() => {
    setConfig({ order: [...allLevels], enabled: [...defaultEnabled] });
  }, [allLevels, defaultEnabled, setConfig]);

  const buildItems = useCallback(
    <T,>(rows: readonly T[], getValue: (row: T, level: L) => string, unassigned = '—'): FlattenedGenericItem<T, L>[] => {
      if (view !== 'tree' || activeLevels.length === 0) {
        return rows.map((row) => ({ kind: 'row', row }));
      }
      return flattenGenericTree(buildGenericTree(rows, activeLevels, getValue, unassigned), collapsed);
    },
    [view, activeLevels, collapsed],
  );

  return {
    view,
    setView,
    isTree: view === 'tree' && activeLevels.length > 0,
    config,
    setConfig,
    resetConfig,
    activeLevels,
    collapsed,
    toggleGroup,
    buildItems,
  };
}

/** Closes a popover on a click outside its box or on Escape. */
function useDismiss(open: boolean, close: () => void, box: React.RefObject<HTMLDivElement>) {
  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close, box]);
}

const RESET_BUTTON =
  'inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 rounded px-1';
const MOVE_BUTTON = 'p-0.5 rounded text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 disabled:opacity-30';

function HierarchyLevelRow<L extends string>({ opt, enabled, first, last, onToggle, onMove }: {
  opt: HierarchyLevelOption<L>;
  enabled: boolean;
  first: boolean;
  last: boolean;
  onToggle: () => void;
  onMove: (delta: -1 | 1) => void;
}) {
  const { t } = useLanguage();
  return (
    <li className={`flex items-center gap-1.5 px-1.5 py-1 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700/60 ${opt.hidden ? 'opacity-55' : ''}`}>
      <input type="checkbox" checked={enabled} onChange={onToggle} aria-label={opt.label} />
      <span className="flex-1 truncate font-medium text-slate-800 dark:text-slate-100">
        {opt.label}
        {opt.hidden && <span className="ml-1 text-[10px] font-normal text-slate-500 dark:text-slate-400">{t('hierarchy.filtered')}</span>}
      </span>
      <button type="button" disabled={first} onClick={() => onMove(-1)} aria-label={t('hierarchy.moveUp', { level: opt.label })} className={MOVE_BUTTON}>
        <ArrowUp className="w-3 h-3" />
      </button>
      <button type="button" disabled={last} onClick={() => onMove(1)} aria-label={t('hierarchy.moveDown', { level: opt.label })} className={MOVE_BUTTON}>
        <ArrowDown className="w-3 h-3" />
      </button>
    </li>
  );
}

/** The levels in the config's order, then any level the config does not know yet. */
function levelOrder<L extends string>(levels: readonly HierarchyLevelOption<L>[], config: GenericHierarchyConfig<L>): L[] {
  const known = new Set(levels.map((l) => l.id));
  return [...config.order.filter((id) => known.has(id)), ...levels.map((l) => l.id).filter((id) => !config.order.includes(id))];
}

function HierarchyPanel<L extends string>({ levels, config, onChange, onReset }: {
  levels: readonly HierarchyLevelOption<L>[];
  config: GenericHierarchyConfig<L>;
  onChange: (next: GenericHierarchyConfig<L>) => void;
  onReset: () => void;
}) {
  const { t } = useLanguage();
  const byId = new Map(levels.map((l) => [l.id, l]));
  const order = levelOrder(levels, config);
  const enabledSet = new Set(config.enabled);
  const toggle = (id: L) => {
    const next = toggled(enabledSet, id);
    onChange({ order, enabled: order.filter((l) => next.has(l)) });
  };
  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    onChange({ order: next, enabled: next.filter((l) => enabledSet.has(l)) });
  };
  return (
    <div
      role="dialog"
      aria-label={t('hierarchy.dialog')}
      className="absolute right-0 top-full mt-1 z-30 w-64 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-lg p-2.5 space-y-1.5 text-xs"
    >
      <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-700">
        <span className="font-bold text-slate-700 dark:text-slate-200">{t('hierarchy.title')}</span>
        <button type="button" onClick={onReset} className={RESET_BUTTON}>
          <RotateCcw className="w-3 h-3" /> {t('hierarchy.reset')}
        </button>
      </div>
      <ul className="space-y-1">
        {order.map((id, idx) => (
          <HierarchyLevelRow
            key={id}
            opt={byId.get(id) as HierarchyLevelOption<L>}
            enabled={enabledSet.has(id)}
            first={idx === 0}
            last={idx === order.length - 1}
            onToggle={() => toggle(id)}
            onMove={(delta) => move(idx, delta)}
          />
        ))}
      </ul>
    </div>
  );
}

/** Popover button + Table | Tree toggle matching the `To buy` screen. */
export function HierarchyToolbar<L extends string>({
  levels,
  config,
  onChange,
  onReset,
  view,
  onViewChange,
  hideSwitch = false,
}: {
  levels: readonly HierarchyLevelOption<L>[];
  config: GenericHierarchyConfig<L>;
  onChange: (next: GenericHierarchyConfig<L>) => void;
  onReset: () => void;
  view: OrgView;
  onViewChange: (v: OrgView) => void;
  hideSwitch?: boolean;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, box);
  return (
    <div className={`inline-flex items-center gap-2${hideSwitch ? '' : ' ml-auto'}`}>
      <div ref={box} className="relative">
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className={`${buttonClass.secondary} !py-1`}
          title={t('hierarchy.buttonTip')}
        >
          <ListTree className="w-3.5 h-3.5" />
          <span>{t('hierarchy.button')}</span>
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
        {open && <HierarchyPanel levels={levels} config={config} onChange={onChange} onReset={onReset} />}
      </div>
      {!hideSwitch && <OrgViewSwitch value={view} onChange={onViewChange} />}
    </div>
  );
}

/** Level options named from `hierarchy.level.*`; `hidden` marks levels a filter already fixes. */
export function useLevelOptions<L extends string>(ids: readonly L[], hidden: readonly L[] = []): HierarchyLevelOption<L>[] {
  const { t } = useLanguage();
  return ids.map((id) => ({ id, label: t(`hierarchy.level.${id}`), hidden: hidden.includes(id) || undefined }));
}

/** The translated name of a level, for the group rows. */
export function useLevelLabel(): (level: string) => string {
  const { t } = useLanguage();
  return (level) => t(`hierarchy.level.${level}`);
}

export type TableHierarchy<L extends string> = ReturnType<typeof useTableHierarchy<L>>;

/** The toolbar wired to a `useTableHierarchy` state. */
export function HierarchyControl<L extends string>({ hierarchy, levels, hideSwitch }: {
  hierarchy: TableHierarchy<L>;
  levels: readonly HierarchyLevelOption<L>[];
  hideSwitch?: boolean;
}) {
  return (
    <HierarchyToolbar
      levels={levels}
      config={hierarchy.config}
      onChange={hierarchy.setConfig}
      onReset={hierarchy.resetConfig}
      view={hierarchy.view}
      onViewChange={hierarchy.setView}
      hideSwitch={hideSwitch}
    />
  );
}

/** `HierarchyControl` on its own strip at the top of a table card. */
export function HierarchyStrip<L extends string>({ hierarchy, levels }: { hierarchy: TableHierarchy<L>; levels: readonly HierarchyLevelOption<L>[] }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
      <HierarchyControl hierarchy={hierarchy} levels={levels} />
    </div>
  );
}

const DEPTH_PAD = ['pl-3', 'pl-7', 'pl-11', 'pl-14', 'pl-16', 'pl-20'] as const;
const DEPTH_BG = [
  'bg-slate-100/90 dark:bg-slate-800/80 font-bold text-slate-900 dark:text-slate-100',
  'bg-slate-50/90 dark:bg-slate-800/50 font-semibold text-slate-800 dark:text-slate-200',
  'bg-slate-50/60 dark:bg-slate-900/60 font-semibold text-slate-700 dark:text-slate-300',
  'bg-surface dark:bg-slate-900/40 font-medium text-slate-700 dark:text-slate-300',
  'bg-surface dark:bg-slate-900/30 text-slate-600 dark:text-slate-300',
  'bg-surface dark:bg-slate-900/20 text-slate-600 dark:text-slate-400',
] as const;

export function GenericGroupRow<T, L extends string>({
  node,
  collapsed,
  colSpan,
  labelOf,
  onToggle,
}: {
  node: GenericGroupNode<T, L>;
  collapsed: boolean;
  colSpan: number;
  labelOf: (level: L) => string;
  onToggle: (key: string) => void;
}) {
  const pad = DEPTH_PAD[node.depth] ?? 'pl-20';
  const bg = DEPTH_BG[node.depth] ?? DEPTH_BG[5];
  return (
    <tr
      onClick={() => onToggle(node.key)}
      className={`cursor-pointer select-none border-b border-slate-200/70 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors ${bg}`}
    >
      <td colSpan={colSpan} className={`py-1.5 pr-3 ${pad} text-xs`}>
        <div className="flex items-center gap-1.5 flex-wrap">
          {collapsed ? <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
          {node.segments.map((seg, i) => (
            <React.Fragment key={`${seg.level}-${i}`}>
              {i > 0 && <span className="text-slate-500 dark:text-slate-400">›</span>}
              <span className="inline-flex items-baseline gap-1 max-w-[260px]">
                <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold shrink-0">{labelOf(seg.level)}</span>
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
