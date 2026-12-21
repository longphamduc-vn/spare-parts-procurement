import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Layers, ListChecks, PackageCheck, PackageSearch } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { usePermissions } from '../../hooks/usePermissions';
import { usePoProgress } from '../../hooks/usePoProgress';
import { ROUTES } from '../../routes/config';
import type { RequisitionItem } from '../../types/requisition';
import type { TabDef } from '../common/Tabs';
import { buttonClass } from '../common/Drawer';
import { HierarchyControl, useTableHierarchy, type HierarchyLevelOption } from '../common/HierarchyPopover';
import { PageToolbar } from '../common/PageToolbar';
import { SIGNED_OUT } from '../poTracking/poErrors';
import { PoLinesTab } from '../poTracking/PoLinesTab';
import { ProgressDrawer } from '../progress/ProgressDrawer';
import { ProgressBanners, ProgressChips, ProgressToolbar, RefreshFromEmsButton } from '../progress/ProgressToolbar';
import { ProgressTable, type ProgressGroup } from '../progress/ProgressTable';
import { RESET_FILTERS, useProgressFilters } from '../progress/useProgressFilters';
import type { SectionTabs } from '../setup/sectionTabs';

export type ProgressTab = 'requisition' | 'batch' | 'po-lines';
type Mode = Exclude<ProgressTab, 'po-lines'>;

const NO_BATCH_KEY = '__NO_BATCH__';

/**
 * (4) Progress tracking, one tab line: the requisitions (by requisition or by batch), from review
 * to EMS PO and receiving; and, for ADMIN and LEC, the EMS PO lines with their corrections.
 */
export const ProgressView: React.FC = () => {
  const { t } = useLanguage();
  const can = usePermissions();
  const navigate = useNavigate();
  const { tab } = useParams<{ tab?: string }>();
  const tabs: TabDef<ProgressTab>[] = [
    ...(can.readRequisitions
      ? [
          { id: 'requisition' as const, label: t('progress.byRequisition', 'By requisition'), icon: <ListChecks className="w-4 h-4" /> },
          { id: 'batch' as const, label: t('progress.byBatch', 'By batch'), icon: <Layers className="w-4 h-4" /> },
        ]
      : []),
    ...(can.readEmsPo ? [{ id: 'po-lines' as const, label: t('progress.tabPoLines', 'EMS PO lines'), icon: <PackageSearch className="w-4 h-4" /> }] : []),
  ];
  if (!tabs.length) return <Navigate to={ROUTES.ROOT} replace />;
  const active = tabs.find((d) => d.id === tab)?.id;
  if (!active) return <Navigate to={`${ROUTES.PROGRESS}/${tabs[0].id}`} replace />;

  const sections: SectionTabs = {
    tabs,
    active,
    onChange: (id) => navigate(`${ROUTES.PROGRESS}/${id}`),
    ariaLabel: t('progress.tabsLabel', 'Progress views'),
  };
  return active === 'po-lines' ? <PoLinesTab sections={sections} /> : <RequisitionProgress mode={active} sections={sections} />;
};

/** Rows in one group, or grouped by batch: real batches first (newest first), loose requisitions last. */
function useGroups(rows: RequisitionItem[], mode: Mode): ProgressGroup[] {
  const { t } = useLanguage();
  return useMemo((): ProgressGroup[] => {
    if (mode !== 'batch') return [{ key: 'all', label: '', isBatch: false, items: rows }];
    const map = new Map<string, RequisitionItem[]>();
    rows.forEach((r) => {
      const k = r.batchId ?? NO_BATCH_KEY;
      map.set(k, [...(map.get(k) ?? []), r]);
    });
    const list = [...map].map(([key, items]) => ({
      key,
      label: key === NO_BATCH_KEY ? t('progress.noBatchGroup', 'Individual requisitions (no batch)') : key,
      isBatch: key !== NO_BATCH_KEY,
      items,
    }));
    list.sort((a, b) => {
      if (a.isBatch !== b.isBatch) return a.isBatch ? -1 : 1;
      return (b.items[0]?.createdAt ?? '').localeCompare(a.items[0]?.createdAt ?? '');
    });
    return list;
  }, [rows, mode, t]);
}

/** The PO line of each shown requisition, from procurement-api's stored EMS lines, read as rows appear. */
function useRowsPo(rows: RequisitionItem[]) {
  const po = usePoProgress();
  const { ems, loadMissing } = po;
  const rowIds = useMemo(() => rows.map((r) => r.id), [rows]);
  useEffect(() => {
    void loadMissing(rowIds);
  }, [rowIds, loadMissing]);
  // Signed out (tests, no API) is no failure to report: the drawer asks for a login.
  const emsErrorCount = useMemo(() => rowIds.filter((id) => ems[id]?.error && ems[id]?.error !== SIGNED_OUT).length, [rowIds, ems]);
  return { ...po, rowIds, emsErrorCount };
}

/** The PO bundle of a batch comes in a later step: the button shows where it will be. */
const PoBundleButton: React.FC = () => {
  const { t } = useLanguage();
  return (
    <button type="button" disabled className={`${buttonClass.secondary} whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed`}
      title={t('progress.poBundleSoon', 'Not available yet: the PO bundle of a batch comes in a later step.')}>
      <PackageCheck className="w-3.5 h-3.5" /> {t('progress.poBundle', 'Build PO bundle')}
    </button>
  );
};

export const PROGRESS_REQ_HIERARCHY_LEVELS = ['team', 'process', 'status', 'requestor'] as const;
export type ProgressReqHierarchyLevel = (typeof PROGRESS_REQ_HIERARCHY_LEVELS)[number];
const HIERARCHY_OPTIONS: HierarchyLevelOption<ProgressReqHierarchyLevel>[] = [
  { id: 'team', label: 'Team' },
  { id: 'process', label: 'Process' },
  { id: 'status', label: 'Status' },
  { id: 'requestor', label: 'Requestor' },
];

const RequisitionProgress: React.FC<{ mode: Mode; sections: SectionTabs }> = ({ mode, sections }) => {
  const { requisitions } = useProcurement();
  const { t } = useLanguage();
  const [openId, setOpenId] = useState<string | null>(null);
  const filters = useProgressFilters();
  const { rows } = filters;
  const { ems, rowIds, emsErrorCount, loadEms, refreshAll, showLinked, isRefreshingEms } = useRowsPo(rows);
  const hierarchy = useTableHierarchy<ProgressReqHierarchyLevel>('progress:hierarchy', PROGRESS_REQ_HIERARCHY_LEVELS, ['team', 'process'], 'table');
  const groups = useGroups(rows, mode);
  const orderedRows = useMemo(() => (mode === 'batch' ? groups.flatMap((g) => g.items) : rows), [mode, groups, rows]);
  const openIndex = openId ? orderedRows.findIndex((r) => r.id === openId) : -1;
  const openReq = requisitions.find((r) => r.id === openId);

  // Every shown row is read already (useRowsPo).
  const openRow = (r: RequisitionItem) => setOpenId(r.id);

  return (
    <div className="space-y-4">
      <PageToolbar
        {...sections}
        count={t('progress.rowCount', '{{n}} requisition(s)', { n: rows.length })}
        onReset={filters.hasCustomFilters ? () => filters.setFilter(RESET_FILTERS) : undefined}
        actions={
          <>
            {mode === 'batch' && <PoBundleButton />}
            <RefreshFromEmsButton fetchable={rowIds.length} refreshing={isRefreshingEms} onRefresh={() => void refreshAll(rowIds)} />
          </>
        }
      />
      <ProgressToolbar filters={filters} />
      <ProgressBanners filters={filters} emsErrors={emsErrorCount} />
      <ProgressTable groups={groups} grouped={mode === 'batch'} empty={rows.length === 0} ems={ems} overdue={filters.overdue} openId={openId} onOpen={openRow}
        hierarchy={mode === 'requisition' ? hierarchy : undefined}
        chips={<><ProgressChips filters={filters} />{mode === 'requisition' && <HierarchyControl hierarchy={hierarchy} levels={HIERARCHY_OPTIONS} />}</>} />
      <p className="px-1 text-[11px] text-slate-600 dark:text-slate-400">{t('progress.stageLegend', 'Stages: Submitted → Reviewed → PO issued → Shipped → Received')}</p>
      {openReq && (
        <ProgressDrawer
          key={openReq.id}
          req={openReq}
          ems={ems[openReq.id]}
          onRefreshEms={() => void loadEms(openReq.id)}
          onLinked={(line) => showLinked(openReq.id, line)}
          onClose={() => setOpenId(null)}
          position={openIndex >= 0 ? { index: openIndex, total: orderedRows.length } : undefined}
          onStep={(delta) => setOpenId(orderedRows[openIndex + delta]?.id ?? openId)}
        />
      )}
    </div>
  );
};
