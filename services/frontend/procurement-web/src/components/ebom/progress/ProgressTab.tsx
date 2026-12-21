import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Gauge } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { ebomPath } from '../../../routes/config';
import { ebomApi } from '../../../services/ebomApi';
import type { ProgressData, ProgressLevel, ProgressLine } from '../../../types/ebom';
import { inputClass } from '../../common/Drawer';
import { EmptyState } from '../../common/EmptyState';
import { FilterBar } from '../../common/FilterBar';
import { FindInput } from '../../common/FindInput';
import { GenericGroupRow, HierarchyStrip, useTableHierarchy, type HierarchyLevelOption, type TableHierarchy } from '../../common/HierarchyPopover';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import type { SectionTabs } from '../../setup/sectionTabs';
import { MUTED, NUM, ProcessSelect, TABLE, TBODY, TD, TH, THEAD, shortTime } from '../ebomUi';
import { useEbomQuery } from '../useEbom';

const COLUMNS = [['target', 'w-64'], ['line', 'w-16'], ['assemblies', 'w-40 text-right'], ['required', 'w-56'], ['coarse', 'w-24 text-right'], ['differs', 'w-56'], ['updated', 'w-36']] as const;

const pct = (part: number, whole: number) => (whole ? Math.round((part * 100) / whole) : 0);

/** Assemblies with codes as a bar and a figure: coverage, not correctness. */
const Coverage: React.FC<{ line: ProgressLine }> = ({ line: l }) => (
  <div className="flex items-center justify-end gap-2">
    <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
      <div className="h-full bg-blue-600" style={{ width: `${pct(l.assemblies_with_codes, l.assemblies)}%` }} />
    </div>
    <span className="font-mono tabular-nums">{l.assemblies_with_codes}/{l.assemblies} · {pct(l.assemblies_with_codes, l.assemblies)}%</span>
  </div>
);

const Row: React.FC<{ line: ProgressLine; onOpen: (l: ProgressLine) => void }> = ({ line: l, onOpen }) => {
  const { t } = useLanguage();
  const missing = l.missing_types.join(', ');
  const name = [l.machine, l.unit].filter(Boolean).join(' › ') || l.code;
  return (
    <tr onClick={() => onOpen(l)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
      <td className={TD}><div className="font-bold truncate" title={name}>{name}</div><div className={`font-mono ${MUTED}`}>{l.code}</div></td>
      <td className={`${TD} font-mono`}>{l.line_id || '—'}</td>
      <td className={TD}><Coverage line={l} /></td>
      <td className={TD}>
        <div className="font-mono tabular-nums">{l.required_met}/{l.required_attached}</div>
        {missing && <div className="truncate text-amber-700 dark:text-amber-400" title={missing}>{t('ebomProgress.missing', { list: missing })}</div>}
      </td>
      <td className={`${TD} ${NUM}`}>{l.coarse_rows || '—'}</td>
      <td className={`${TD} truncate ${MUTED}`} title={l.differs.join(', ')}>{l.differs.length ? t('ebomProgress.differCount', { n: l.differs.length }) : '—'}</td>
      <td className={`${TD} font-mono tabular-nums ${MUTED}`}>{shortTime(l.updated_at)}</td>
    </tr>
  );
};

/** Filters of the tab: search, process, machine or unit level, one line. */
const Filters: React.FC<{
  search: string;
  onSearch: (v: string) => void;
  process: string;
  onProcess: (code: string) => void;
  level: ProgressLevel;
  onLevel: (l: ProgressLevel) => void;
  line: string;
  onLine: (l: string) => void;
  lines: string[];
}> = ({ search, onSearch, process, onProcess, level, onLevel, line, onLine, lines }) => {
  const { t } = useLanguage();
  return (
    <FilterBar>
      <div className="w-full sm:flex-1 sm:max-w-md min-w-[220px]">
        <FindInput value={search} onChange={onSearch} placeholder={t('ebom.filter.search')} aria-label={t('ebom.filter.search')} clearLabel={t('setup.clearFind')} className="w-full" />
      </div>
      <ProcessSelect value={process} onChange={onProcess} />
      <select value={level} onChange={(e) => onLevel(e.target.value as ProgressLevel)} aria-label={t('ebomProgress.level')} className={`${inputClass} !w-40`}>
        <option value="MACHINE">{t('ebomProgress.byMachine')}</option>
        <option value="UNIT">{t('ebomProgress.byUnit')}</option>
      </select>
      <select value={line} onChange={(e) => onLine(e.target.value)} aria-label={t('ebom.filter.line')} className={`${inputClass} !w-40`}>
        <option value="">{t('ebom.filter.allLines')}</option>
        {lines.map((l) => <option key={l} value={l}>{l}</option>)}
      </select>
      <span className={MUTED}>{t('ebomProgress.hint')}</span>
    </FilterBar>
  );
};

const Footer: React.FC<{ data: ProgressData }> = ({ data }) => {
  const { t } = useLanguage();
  return <p className="px-3 py-2 border-t border-slate-100 dark:border-slate-800 font-semibold">{t('ebomProgress.codes', { n: data.codes, open: data.codes_not_placed })}</p>;
};

const PROGRESS_HIERARCHY_LEVELS = ['line', 'machine', 'unit'] as const;
type ProgressHierarchyLevel = (typeof PROGRESS_HIERARCHY_LEVELS)[number];
const HIERARCHY_OPTIONS: HierarchyLevelOption<ProgressHierarchyLevel>[] = [
  { id: 'line', label: 'Line' },
  { id: 'machine', label: 'Machine' },
  { id: 'unit', label: 'Unit' },
];
const levelLabel = (lvl: ProgressHierarchyLevel) => HIERARCHY_OPTIONS.find((o) => o.id === lvl)?.label ?? lvl;
function levelValue(l: ProgressLine, lvl: ProgressHierarchyLevel): string {
  if (lvl === 'line') return l.line_id || '';
  if (lvl === 'machine') return l.machine || '';
  return l.unit || '';
}

/** The rows, under their group rows when the tree view is on. */
const ProgressRows: React.FC<{ rows: ProgressLine[]; hierarchy: TableHierarchy<ProgressHierarchyLevel>; onOpen: (l: ProgressLine) => void }> = ({ rows, hierarchy, onOpen }) => (
  <>
    {hierarchy.buildItems(rows, levelValue).map((item) =>
      item.kind === 'group' ? (
        <GenericGroupRow
          key={item.node.key}
          node={item.node}
          collapsed={item.collapsed}
          colSpan={COLUMNS.length}
          labelOf={levelLabel}
          onToggle={hierarchy.toggleGroup}
        />
      ) : (
        <Row key={item.row.code} line={item.row} onOpen={onOpen} />
      ),
    )}
  </>
);

/** EBOM › Progress: per machine (or unit), how far the registration got. A click opens Register on it. */
export const ProgressTab: React.FC<{ sections: SectionTabs; process: string; onProcess: (code: string) => void }> = ({ sections, process, onProcess }) => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [level, setLevel] = useState<ProgressLevel>('MACHINE');
  const [line, setLine] = useState('');
  const [search, setSearch] = useState('');
  const all = useEbomQuery(process ? (token) => ebomApi.progress(token, process, level) : null, `${process}|${level}`);
  const lines = [...new Set((all.data?.lines ?? []).map((l) => l.line_id).filter(Boolean))].sort();
  const q = search.trim().toLowerCase();
  const rows = (all.data?.lines ?? []).filter((l) => {
    if (line && l.line_id !== line) return false;
    if (q) {
      const hay = `${l.code} ${l.machine} ${l.unit} ${l.line_id}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const hierarchy = useTableHierarchy<ProgressHierarchyLevel>('ebom:progress:hierarchy', PROGRESS_HIERARCHY_LEVELS, ['line', 'machine'], 'table', line ? ['line'] : []);
  const hierarchyOptions = HIERARCHY_OPTIONS.map((o) => (o.id === 'line' ? { ...o, hidden: Boolean(line) } : o));
  const open = (l: ProgressLine) => navigate(ebomPath('register', { process, target: l.code }));
  const empty = all.loading ? t('common.loading') : t('ebomProgress.empty');
  return (
    <div className="space-y-4 text-xs">
      <PageToolbar {...sections} loading={all.loading} count={t('ebomProgress.count', { n: rows.length })} />
      <Filters search={search} onSearch={setSearch} process={process} onProcess={onProcess} level={level} onLevel={setLevel} line={line} onLine={setLine} lines={lines} />
      {all.error && <p role="alert" className="text-rose-600 dark:text-rose-400">{t('ebom.loadFailed', { error: all.error })}</p>}
      <Panel className="overflow-hidden">
        <HierarchyStrip hierarchy={hierarchy} levels={hierarchyOptions} />
        <div className="overflow-x-auto">
          <table className={`${TABLE} min-w-[1000px]`} aria-label={t('ebom.tab.progress')}>
            <thead className={THEAD}><tr>{COLUMNS.map(([key, width]) => <th key={key} className={`${TH} ${width}`}>{t(`ebomProgress.col.${key}`)}</th>)}</tr></thead>
            <tbody className={TBODY}>
              {rows.length === 0 && <EmptyState icon={Gauge} colSpan={COLUMNS.length}>{empty}</EmptyState>}
              <ProgressRows rows={rows} hierarchy={hierarchy} onOpen={open} />
            </tbody>
          </table>
        </div>
        {all.data && <Footer data={all.data} />}
      </Panel>
    </div>
  );
};
