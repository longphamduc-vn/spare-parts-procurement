import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FileSpreadsheet, FileUp } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { usePermissions } from '../../hooks/usePermissions';
import { MenuButton, type MenuItem } from '../common/MenuButton';
import { PageToolbar } from '../common/PageToolbar';
import type { SectionTabs } from '../setup/sectionTabs';
import { FindInput } from '../common/FindInput';
import { FilterBar } from '../common/FilterBar';
import { HierarchyStrip, useTableHierarchy, type HierarchyLevelOption } from '../common/HierarchyPopover';
import { buttonClass, inputClass } from '../common/Drawer';
import type { EmsPoLine } from '../../services/emsPoApi';
import { CARD, Message } from '../common/panelUi';
import type { PoSource, PoView } from './poLines';
import { PoImportModal } from './PoImportModal';
import { PoLineDrawer } from './PoLineDrawer';
import { PoLinesTable } from './PoLinesTable';
import { poErrorText } from './poErrors';
import { usePoExport } from './usePoExport';
import { usePoLines, type PoLines } from './usePoLines';

const VIEW_LABEL: Record<PoView, string> = { open: 'Open', action: 'Needs action (rejected)', all: 'All lines', aside: 'Set aside' };
const SOURCE_LABEL: Record<PoSource, string> = { all: 'Normal and emergency', po: 'Normal PO', emergency: 'Emergency PO' };

export const PO_HIERARCHY_LEVELS = ['budgetDept', 'requestorDept', 'status', 'poNo'] as const;
export type PoHierarchyLevel = (typeof PO_HIERARCHY_LEVELS)[number];
const HIERARCHY_OPTIONS: HierarchyLevelOption<PoHierarchyLevel>[] = [
  { id: 'budgetDept', label: 'Budget team' },
  { id: 'requestorDept', label: 'Requestor dept' },
  { id: 'status', label: 'Status' },
  { id: 'poNo', label: 'PO No' },
];

/**
 * Progress › EMS PO lines: the WO lines loaded from EMS (Settings › EMS sync), their status and
 * price, with the Admin's corrections; the server filters and pages. ProgressView shows the tab
 * to ADMIN and LEC only.
 */
export const PoLinesTab: React.FC<{ sections: SectionTabs }> = ({ sections }) => {
  const perms = usePermissions();
  const canCorrect = perms.correctEmsPo;
  const canIgnore = perms.ignoreEmsPo;
  const { t } = useLanguage();
  const po = usePoLines();
  const [open, setOpen] = useState<EmsPoLine | null>(null);
  const [importing, setImporting] = useState(false);
  const hierarchy = useTableHierarchy<PoHierarchyLevel>('poTracking:hierarchy', PO_HIERARCHY_LEVELS, ['budgetDept', 'status'], 'table');
  const changed = (line: EmsPoLine) => {
    po.replaceLine(line);
    setOpen(line);
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      <PageToolbar
        {...sections}
        count={po.page ? t('poTracking.count', '{{n}} line(s)', { n: po.page.total.toLocaleString('en-US') }) : undefined}
        loading={po.loading}
        onReset={po.reset}
        actions={<ExcelButtons po={po} onImport={canCorrect ? () => setImporting(true) : undefined} />}
      />
      <Filters po={po} />
      {po.error != null && <Message tone="error">{poErrorText(t, po.error)}</Message>}
      <section className={CARD}>
        <HierarchyStrip hierarchy={hierarchy} levels={HIERARCHY_OPTIONS} />
        {po.page ? <PoLinesTable lines={po.page.lines} onOpen={setOpen} hierarchy={hierarchy} /> : (
          <p className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">{t('poTracking.loading', 'Reading the PO lines…')}</p>
        )}
        {po.page && po.page.total > po.pageSize && <Pager po={po} />}
      </section>
      {importing && (
        <PoImportModal onDone={() => { setImporting(false); po.reload(); }} onClose={() => setImporting(false)} />
      )}
      {open && (
        <PoLineDrawer line={open} canCorrect={canCorrect} canIgnore={canIgnore} onChanged={changed} onClose={() => setOpen(null)} />
      )}
    </div>
  );
};

/** Export of the filtered lines; Import of corrections for the Admin (the exported file is the template). */
const ExcelButtons: React.FC<{ po: PoLines; onImport?: () => void }> = ({ po, onImport }) => {
  const { t } = useLanguage();
  const excel = usePoExport(po.filters);
  const empty = !po.page?.total;
  const items: MenuItem[] = [
    {
      id: 'export',
      label: excel.exporting ? t('poTracking.export.running', 'Exporting…') : t('setup.menu.export'),
      icon: <Download className="h-3.5 w-3.5" />,
      onSelect: () => void excel.run(),
      disabled: empty || excel.exporting,
      title: empty ? t('poTracking.export.empty', 'No line to export.') : t('poTracking.export.hint', 'Every line of the filters, all pages.'),
    },
    ...(onImport
      ? [{ id: 'import', label: t('setup.menu.import'), icon: <FileUp className="h-3.5 w-3.5" />, onSelect: onImport }]
      : []),
  ];
  return <MenuButton label={t('setup.menu.excel')} icon={<FileSpreadsheet className="h-3.5 w-3.5" />} items={items} />;
};

const Filters: React.FC<{ po: PoLines }> = ({ po }) => {
  const { t } = useLanguage();
  const f = po.filters;
  return (
    <FilterBar>
      <select aria-label={t('poTracking.view', 'Lines')} value={f.view} onChange={(e) => po.setFilters({ view: e.target.value as PoView })} className={`${inputClass} !w-52`}>
        {(Object.keys(VIEW_LABEL) as PoView[]).map((v) => <option key={v} value={v}>{t(`poTracking.views.${v}`, VIEW_LABEL[v])}</option>)}
      </select>
      <select aria-label={t('poTracking.source', 'Source')} value={f.source} onChange={(e) => po.setFilters({ source: e.target.value as PoSource })} className={`${inputClass} !w-44`}>
        {(Object.keys(SOURCE_LABEL) as PoSource[]).map((s) => <option key={s} value={s}>{t(`poTracking.sources.${s}`, SOURCE_LABEL[s])}</option>)}
      </select>
      <input type="month" aria-label={t('poTracking.month', 'Request month')} value={f.month} onChange={(e) => po.setFilters({ month: e.target.value })}
        className={`${inputClass} !w-40 font-mono`} />
      <FindInput value={f.q} onChange={(q) => po.setFilters({ q })} onClear={() => po.setFilters({ q: '' })}
        clearLabel={t('poTracking.clearSearch', 'Clear the search')} placeholder={t('poTracking.search', 'WO, PRV, PO, PO request or Q-Code')} className="w-full sm:w-72" />
    </FilterBar>
  );
};

const Pager: React.FC<{ po: PoLines }> = ({ po }) => {
  const { t } = useLanguage();
  const total = po.page?.total ?? 0;
  return (
    <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-2 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
      <span className="font-mono tabular-nums">
        {t('poTracking.range', '{{from}}–{{to}} of {{total}}', { from: po.offset + 1, to: Math.min(po.offset + po.pageSize, total), total })}
      </span>
      <button type="button" onClick={po.prev} disabled={!po.canPrev} aria-label={t('poTracking.prev', 'Previous page')} className={buttonClass.ghost}>
        <ChevronLeft className="h-4 w-4" />
      </button>
      <button type="button" onClick={po.next} disabled={!po.canNext} aria-label={t('poTracking.next', 'Next page')} className={buttonClass.ghost}>
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
};
