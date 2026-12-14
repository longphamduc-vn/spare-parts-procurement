import React, { useMemo, useState } from 'react';
import { Layers } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { Tabs } from '../common/Tabs';
import { ProgressDrawer } from '../progress/ProgressDrawer';
import { ProgressBanners, ProgressKpis, ProgressToolbar } from '../progress/ProgressToolbar';
import { ProgressTable, type ProgressGroup } from '../progress/ProgressTable';
import { useProgressFilters } from '../progress/useProgressFilters';
import { usePoProgress } from '../../hooks/usePoProgress';
import type { RequisitionItem } from '../../types/requisition';

type Mode = 'requisition' | 'batch';

const NO_BATCH_KEY = '__NO_BATCH__';

/** (4) Progress tracking: where each requisition is, from review to EMS PO and receiving. */
export const ProgressView: React.FC = () => {
  const { requisitions } = useProcurement();
  const { t } = useLanguage();
  const [mode, setMode] = useState<Mode>('requisition');
  const [openId, setOpenId] = useState<string | null>(null);
  const filters = useProgressFilters();
  const { rows } = filters;

  // EMS PO progress per requisition, read when a row opens or by Refresh.
  const { ems, loadEms, refreshAll, isRefreshingEms } = usePoProgress();

  const groups = useMemo((): ProgressGroup[] => {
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
    // Real batches first (newest item first), unbatched requisitions last.
    list.sort((a, b) => {
      if (a.isBatch !== b.isBatch) return a.isBatch ? -1 : 1;
      return (b.items[0]?.createdAt ?? '').localeCompare(a.items[0]?.createdAt ?? '');
    });
    return list;
  }, [rows, mode, t]);

  const realBatchCount = useMemo(() => new Set(rows.map((r) => r.batchId).filter(Boolean)).size, [rows]);
  const fetchableRows = useMemo(() => rows.filter((r) => Boolean(r.itemCode)), [rows]);
  const emsErrorCount = useMemo(() => rows.filter((r) => ems[r.id]?.error).length, [rows, ems]);
  const orderedRows = useMemo(() => (mode === 'batch' ? groups.flatMap((g) => g.items) : rows), [mode, groups, rows]);

  const openIndex = openId ? orderedRows.findIndex((r) => r.id === openId) : -1;
  const openReq = requisitions.find((r) => r.id === openId);

  const openRow = (r: RequisitionItem) => {
    setOpenId(r.id);
    if (!ems[r.id]) void loadEms(r);
  };

  return (
    <div className="space-y-4">
      <Tabs<Mode>
        active={mode}
        onChange={setMode}
        tabs={[
          { id: 'requisition', label: t('progress.byRequisition', 'By requisition'), count: rows.length },
          { id: 'batch', label: t('progress.byBatch', 'By batch'), count: realBatchCount || undefined, icon: <Layers className="w-3.5 h-3.5" /> },
        ]}
      />
      <ProgressKpis filters={filters} />
      <ProgressToolbar filters={filters} fetchable={fetchableRows.length} refreshing={isRefreshingEms} onRefresh={() => void refreshAll(fetchableRows)} />
      <ProgressBanners filters={filters} emsErrors={emsErrorCount} />
      <ProgressTable groups={groups} grouped={mode === 'batch'} empty={rows.length === 0} ems={ems} overdue={filters.overdue} openId={openId} onOpen={openRow} />

      <div className="text-[11px] text-slate-600 flex items-center justify-between flex-wrap gap-2 px-1 dark:text-slate-400">
        <span>{t('progress.stageLegend', 'Stages: Submitted → Reviewed → PO issued → Shipped → Received')}</span>
      </div>

      {openReq && (
        <ProgressDrawer
          key={openReq.id}
          req={openReq}
          ems={ems[openReq.id]}
          onRefreshEms={() => void loadEms(openReq)}
          onClose={() => setOpenId(null)}
          position={openIndex >= 0 ? { index: openIndex, total: orderedRows.length } : undefined}
          onStep={(delta) => {
            const next = orderedRows[openIndex + delta];
            if (next) openRow(next);
          }}
        />
      )}
    </div>
  );
};
