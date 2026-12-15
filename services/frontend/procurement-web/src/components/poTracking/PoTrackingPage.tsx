import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Download, FileUp, PackageSearch } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { usePermissions } from '../../hooks/usePermissions';
import { ROUTES } from '../../routes/config';
import { PageToolbar } from '../common/PageToolbar';
import { FindInput } from '../common/FindInput';
import { buttonClass, inputClass } from '../common/Drawer';
import type { EmsPoLine } from '../../services/emsPoApi';
import { CARD, Message } from '../views/settings/items/ui';
import type { PoSource, PoView } from './poLines';
import { PoImportModal } from './PoImportModal';
import { PoLineDrawer } from './PoLineDrawer';
import { PoLinesTable } from './PoLinesTable';
import { poErrorText } from './poErrors';
import { usePoExport } from './usePoExport';
import { usePoLines, type PoLines } from './usePoLines';

const VIEW_LABEL: Record<PoView, string> = { open: 'Open', action: 'Needs action (rejected)', all: 'All lines', aside: 'Set aside' };
const SOURCE_LABEL: Record<PoSource, string> = { all: 'Normal and emergency', po: 'Normal PO', emergency: 'Emergency PO' };
const SELECT = `${inputClass} w-auto`;
const SECONDARY = `${buttonClass.secondary} whitespace-nowrap`;

/**
 * PO tracking: the WO lines loaded from EMS (Settings › EMS sync), their status and price, with the
 * Admin's corrections; the server filters and pages.
 */
export const PoTrackingPage: React.FC = () => {
  const perms = usePermissions();
  // ADMIN and LEC; the others go back to the start page (the server refuses them too).
  if (!perms.readEmsPo) return <Navigate to={ROUTES.ROOT} replace />;
  return <PoTracking canCorrect={perms.correctEmsPo} canIgnore={perms.ignoreEmsPo} />;
};

const PoTracking: React.FC<{ canCorrect: boolean; canIgnore: boolean }> = ({ canCorrect, canIgnore }) => {
  const { t } = useLanguage();
  const po = usePoLines();
  const [open, setOpen] = useState<EmsPoLine | null>(null);
  const [importing, setImporting] = useState(false);
  const changed = (line: EmsPoLine) => {
    po.replaceLine(line);
    setOpen(line);
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      <PageToolbar
        tabs={[{ id: 'lines', label: t('poTracking.tab', 'PO lines'), icon: <PackageSearch className="h-4 w-4" /> }]}
        active="lines"
        count={po.page ? t('poTracking.count', '{{n}} line(s)', { n: po.page.total.toLocaleString('en-US') }) : undefined}
        loading={po.loading}
        onReset={po.reset}
        actions={<ExcelButtons po={po} onImport={canCorrect ? () => setImporting(true) : undefined} />}
      />
      <Filters po={po} />
      {po.error != null && <Message tone="error">{poErrorText(t, po.error)}</Message>}
      <section className={CARD}>
        {po.page ? <PoLinesTable lines={po.page.lines} onOpen={setOpen} /> : (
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
  return (
    <>
      <button type="button" onClick={() => void excel.run()} disabled={empty || excel.exporting} className={SECONDARY}
        title={empty ? t('poTracking.export.empty', 'No line to export.') : t('poTracking.export.hint', 'Every line of the filters, all pages.')}>
        <Download className="h-3.5 w-3.5" /> {excel.exporting ? t('poTracking.export.running', 'Exporting…') : t('common.export')}
      </button>
      {onImport && (
        <button type="button" onClick={onImport} className={SECONDARY}>
          <FileUp className="h-3.5 w-3.5" /> {t('common.import')}
        </button>
      )}
    </>
  );
};

const Filters: React.FC<{ po: PoLines }> = ({ po }) => {
  const { t } = useLanguage();
  const f = po.filters;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label={t('poTracking.view', 'Lines')} value={f.view} onChange={(e) => po.setFilters({ view: e.target.value as PoView })} className={SELECT}>
        {(Object.keys(VIEW_LABEL) as PoView[]).map((v) => <option key={v} value={v}>{t(`poTracking.views.${v}`, VIEW_LABEL[v])}</option>)}
      </select>
      <select aria-label={t('poTracking.source', 'Source')} value={f.source} onChange={(e) => po.setFilters({ source: e.target.value as PoSource })} className={SELECT}>
        {(Object.keys(SOURCE_LABEL) as PoSource[]).map((s) => <option key={s} value={s}>{t(`poTracking.sources.${s}`, SOURCE_LABEL[s])}</option>)}
      </select>
      <input type="month" aria-label={t('poTracking.month', 'Request month')} value={f.month} onChange={(e) => po.setFilters({ month: e.target.value })}
        className={`${SELECT} font-mono`} />
      <FindInput value={f.q} onChange={(q) => po.setFilters({ q })} onClear={() => po.setFilters({ q: '' })}
        clearLabel={t('poTracking.clearSearch', 'Clear the search')} placeholder={t('poTracking.search', 'WO, PRV, PO, PO request or Q-Code')} className="w-72" />
    </div>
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
