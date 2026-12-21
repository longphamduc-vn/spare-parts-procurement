import React, { useState } from 'react';
import { ChipStrip } from '../common/FilterBar';
import { GenericGroupRow, type useTableHierarchy } from '../common/HierarchyPopover';
import { AlertTriangle, ChevronDown, ChevronRight, Clock } from 'lucide-react';
import { Badge } from '../common/Badge';
import { OverdueBadge } from '../requisitions/RequisitionBadges';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import type { OverdueAlert } from '../../utils/overdue';
import type { RequisitionItem } from '../../types/requisition';
import { deliveryRisk, deriveStages, effectiveUsagePlan, progressStatusInfo } from '../../utils/progress';
import { isOpenForReview, reviewPosition } from '../../utils/review';
import { StageIcon, type EmsState } from './StageIcon';
import { PoStatusBadge } from './PoLinkSection';
import { poErrorText } from '../poTracking/poErrors';
import type { ProgressReqHierarchyLevel } from '../views/ProgressView';

const money = (v: number) => `$${v.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
const td = 'py-2.5 px-3';

const TONE_CLASS = {
  failed: 'text-rose-600 dark:text-rose-400 font-semibold',
  warning: 'text-amber-700 dark:text-amber-300 font-semibold',
  done: 'text-emerald-700 dark:text-emerald-400 font-semibold',
} as const;

/** Requisitions of one batch (or all, when not grouped). */
export interface ProgressGroup {
  key: string;
  label: string;
  isBatch: boolean;
  items: RequisitionItem[];
}

const BatchRow: React.FC<{ g: ProgressGroup; collapsed: boolean; onToggle: () => void }> = ({ g, collapsed, onToggle }) => {
  const { t } = useLanguage();
  const total = g.items.reduce((sum, r) => sum + (r.approvedQuantity ?? r.quantity) * (r.estimatedPrice || 0), 0);
  const late = g.items.filter((r) => deliveryRisk(r) === 'LATE').length;
  const received = g.items.filter((r) => r.status === 'FULFILLED').length;
  return (
    <tr className="bg-slate-50/90 dark:bg-slate-800/40">
      <td colSpan={8} className="py-2 px-3">
        <button type="button" onClick={onToggle} className="w-full flex items-center justify-between gap-2 text-left font-bold text-slate-700 dark:text-slate-200">
          <span className="inline-flex items-center gap-1.5">
            {collapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span className={g.isBatch ? 'font-mono text-blue-700 dark:text-blue-300' : ''}>{g.label}</span>
            <span className="font-normal text-slate-500 dark:text-slate-400">
              · {t('progress.batchRequisitions', { count: g.items.length })}
              {' · '}
              {t('progress.batchReceived', { count: received })}
            </span>
            {late > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                {t('progress.batchLate', { count: late })}
              </span>
            )}
          </span>
          <span className="font-mono text-slate-600 dark:text-slate-300">{money(total)}</span>
        </button>
      </td>
    </tr>
  );
};

const UsageCell: React.FC<{ r: RequisitionItem }> = ({ r }) => {
  const { t } = useLanguage();
  const plan = effectiveUsagePlan(r);
  return (
    <td className={`${td} font-mono`}>
      {plan.start ? (
        <>
          <div>
            {plan.start} → {plan.end ?? '?'}
          </div>
          {plan.replanned && (
            <div className="text-[10px] text-amber-700 font-sans dark:text-amber-400" title={r.replanNote}>
              re-scheduled by LEC (was {r.usageStart ?? '?'})
            </div>
          )}
        </>
      ) : (
        <span className="text-slate-500 font-sans dark:text-slate-400">{t('progress.notEntered', 'not entered')}</span>
      )}
    </td>
  );
};

const EtaCell: React.FC<{ r: RequisitionItem }> = ({ r }) => {
  const risk = deliveryRisk(r);
  const start = effectiveUsagePlan(r).start;
  return (
    <td className={`${td} font-mono`}>
      <div className="text-slate-500 dark:text-slate-400">ETD {r.etd ?? '—'}</div>
      <div
        className={`inline-flex items-center gap-1 ${risk === 'LATE' ? 'text-rose-600 dark:text-rose-400 font-bold' : risk === 'TIGHT' ? 'text-amber-700 dark:text-amber-400 font-bold' : ''}`}
        title={
          risk === 'LATE'
            ? `ETA ${r.eta} is after planned usage start ${start}`
            : risk === 'TIGHT'
              ? `ETA ${r.eta} is within 2 days of usage start ${start}`
              : undefined
        }
      >
        <span>ETA {r.eta ?? '—'}</span>
        {risk === 'LATE' && <AlertTriangle className="w-3 h-3 shrink-0" />}
        {risk === 'TIGHT' && <Clock className="w-3 h-3 shrink-0" />}
      </div>
    </td>
  );
};

const muted = 'text-slate-500 dark:text-slate-400';

/** The linked PO line's status and PO, how many lines LEC may link, or the read state. */
const EmsCell: React.FC<{ r: RequisitionItem; e: EmsState | undefined }> = ({ r, e }) => {
  const { t } = useLanguage();
  const po = e?.data;
  let content: React.ReactNode;
  if (e?.loading) content = <span className={muted}>{t('progress.loading', 'loading…')}</span>;
  else if (e?.error)
    content = (
      <span className="text-rose-600" title={poErrorText(t, e.error)}>
        {t('progress.unreachable', 'not read')}
      </span>
    );
  else if (po?.line)
    content = (
      <span>
        <PoStatusBadge line={po.line} />
        <div className={`text-[10px] ${muted} truncate max-w-[110px] font-mono`}>{po.line.po_no ? `PO ${po.line.po_no}` : po.line.wo_no}</div>
      </span>
    );
  else if (po?.suggestions.length) content = <span className={muted}>{t('progress.po.toLink', '{{count}} to link', { count: po.suggestions.length })}</span>;
  else if (e) content = <span className={muted}>{t('progress.notInEms', 'not linked')}</span>;
  else if (r.emsPrvNo || r.systemRequestId) content = <span className={`font-mono text-[11px] ${muted}`}>{r.emsPrvNo ?? r.systemRequestId}</span>;
  else content = <span className="text-slate-300">—</span>;
  return <td className={td}>{content}</td>;
};

/** Code, item and line, as the first columns of a row. */
const ItemCells: React.FC<{ r: RequisitionItem }> = ({ r }) => {
  const { customNames } = useReplenishment();
  const { demandReasons } = useProcurement();
  const itemTitle = (r.itemCode && customNames[r.itemCode]) || r.customName || r.title;
  const qty = r.approvedQuantity ?? r.quantity;
  const qtyChanged = r.approvedQuantity !== undefined && r.approvedQuantity !== r.quantity;
  const priority = demandReasons.find((d) => d.code === r.demandType)?.priority;
  return (
    <>
      <td className={td}>
        <div className="font-mono font-bold text-blue-600 dark:text-blue-400">{r.code}</div>
        <div className="text-[10px] text-slate-500 truncate max-w-[130px] dark:text-slate-400">
          {r.createdAt.slice(0, 10)} · {r.requestorName ?? r.requestedBy}
        </div>
      </td>
      <td className={`${td} max-w-[250px]`}>
        <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">{r.itemCode ?? '—'}</div>
        <div className="truncate text-slate-600 dark:text-slate-400" title={itemTitle}>
          {itemTitle}
        </div>
        <div className="text-[10px] text-indigo-600 dark:text-indigo-300 truncate">
          {r.department} · {r.processStep ?? '—'}
          {r.ebomEmNo && ` · ${r.ebomEmNo}`}
        </div>
      </td>
      <td className={`${td} text-right font-mono`}>
        <div className={qtyChanged ? 'font-bold text-emerald-700 dark:text-emerald-400' : ''}>
          {qty} {r.unit}
        </div>
        {qtyChanged && <div className="text-[10px] text-slate-500 dark:text-slate-400">of {r.quantity}</div>}
      </td>
      <td className={`${td} space-y-1`}>
        {r.demandType ? (
          <Badge variant={priority === 'URGENT' ? 'danger' : priority === 'HIGH' ? 'warning' : 'neutral'} size="sm">
            {r.demandType}
          </Badge>
        ) : (
          '—'
        )}
        {r.overPurchase && (
          <div className="inline-block px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-bold">Over</div>
        )}
      </td>
    </>
  );
};

const ProgressRow: React.FC<{ r: RequisitionItem; e: EmsState | undefined; open: boolean; overdue: OverdueAlert | undefined; onOpen: () => void }> = ({
  r,
  e,
  open,
  overdue,
  onOpen,
}) => {
  const { t } = useLanguage();
  const stages = deriveStages(r, e?.data);
  const info = progressStatusInfo(r, stages, reviewPosition(r));
  const statusText = info.labelKey ? t(info.labelKey, info.defaultLabel) : info.defaultLabel;
  const statusColor = info.tone in TONE_CLASS ? TONE_CLASS[info.tone as keyof typeof TONE_CLASS] : 'text-slate-600 dark:text-slate-300';
  return (
    <tr
      tabIndex={0}
      aria-selected={open}
      onClick={onOpen}
      onKeyDown={(ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          onOpen();
        }
      }}
      className={`cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
        open ? 'bg-blue-50/70 dark:bg-blue-950/40' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
      }`}
    >
      <ItemCells r={r} />
      <td className={td}>
        <div className="flex items-center gap-1" title={stages.map((s) => `${s.label}: ${s.state}`).join(' · ')}>
          {stages.map((s) => (
            <StageIcon key={s.key} stage={s} size="w-3.5 h-3.5" />
          ))}
        </div>
        <div className={`text-[11px] mt-0.5 ${statusColor}`}>{statusText}</div>
        {isOpenForReview(r.status) && (
          <div className="mt-0.5">
            <OverdueBadge alert={overdue} />
          </div>
        )}
      </td>
      <UsageCell r={r} />
      <EtaCell r={r} />
      <EmsCell r={r} e={e} />
    </tr>
  );
};

const ProgressHead: React.FC = () => {
  const { t } = useLanguage();
  const th = 'py-2.5 px-3';
  return (
    <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wider text-slate-500 text-left border-b border-slate-200 dark:border-slate-800 dark:text-slate-400">
      <tr>
        <th className={`${th} w-32`}>{t('progress.colRequisition', 'Requisition')}</th>
        <th className={th}>{t('progress.colPart', 'Q-Code')}</th>
        <th className={`${th} w-20 text-right`}>{t('progress.colQty', 'Qty')}</th>
        <th className={`${th} w-24`}>{t('progress.colReason', 'Reason')}</th>
        <th className={`${th} w-48`}>{t('progress.colProgress', 'Progress')}</th>
        <th className={`${th} w-44`}>{t('progress.colUsagePlan', 'Usage')}</th>
        <th className={`${th} w-36`}>{t('progress.colEtdEta', 'ETD / ETA')}</th>
        <th className={`${th} w-28`}>{t('progress.colEms', 'EMS')}</th>
      </tr>
    </thead>
  );
};

function levelValue(r: RequisitionItem, lvl: ProgressReqHierarchyLevel): string {
  if (lvl === 'team') return r.department || '';
  if (lvl === 'process') return r.processStep || '';
  if (lvl === 'status') return r.status || '';
  return r.requestorName ?? r.requestedBy ?? '';
}

const levelLabel = (lvl: ProgressReqHierarchyLevel) =>
  lvl === 'team' ? 'Team' : lvl === 'process' ? 'Process' : lvl === 'status' ? 'Status' : 'Requestor';

const EmptyRow: React.FC<{ text: string }> = ({ text }) => (
  <tr>
    <td colSpan={8} className="py-12 text-center text-slate-500 dark:text-slate-400">{text}</td>
  </tr>
);

/** Requisitions with their stages, usage plan, ETD/ETA and EMS status; batches can be folded. */
export const ProgressTable: React.FC<{
  groups: ProgressGroup[];
  grouped: boolean;
  empty: boolean;
  ems: Record<string, EmsState | undefined>;
  overdue: ReadonlyMap<string, OverdueAlert>;
  openId: string | null;
  onOpen: (r: RequisitionItem) => void;
  hierarchy?: ReturnType<typeof useTableHierarchy<ProgressReqHierarchyLevel>>;
  /** The quick filter chips, in a strip at the top of the card. */
  chips?: React.ReactNode;
}> = ({ groups, grouped, empty, ems, overdue, openId, onOpen, hierarchy, chips }) => {
  const { t } = useLanguage();
  const [collapsedBatches, setCollapsedBatches] = useState<Set<string>>(new Set());
  const toggleBatch = (key: string) =>
    setCollapsedBatches((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const flatItems = !grouped && hierarchy ? hierarchy.buildItems(groups.flatMap((g) => g.items), levelValue) : null;
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-sm overflow-hidden">
      {chips && <ChipStrip>{chips}</ChipStrip>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1050px] text-xs">
          <ProgressHead />
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {empty && <EmptyRow text={t('progress.emptyState', 'No requisitions match the filters.')} />}
            {flatItems
              ? flatItems.map((item) =>
                  item.kind === 'group' ? (
                    <GenericGroupRow
                      key={item.node.key}
                      node={item.node}
                      collapsed={item.collapsed}
                      colSpan={8}
                      labelOf={levelLabel}
                      onToggle={hierarchy!.toggleGroup}
                    />
                  ) : (
                    <ProgressRow key={item.row.id} r={item.row} e={ems[item.row.id]} open={openId === item.row.id} overdue={overdue.get(item.row.id)} onOpen={() => onOpen(item.row)} />
                  ),
                )
              : groups.map((g) => {
                  const collapsed = grouped && collapsedBatches.has(g.key);
                  return (
                    <React.Fragment key={g.key}>
                      {grouped && <BatchRow g={g} collapsed={collapsed} onToggle={() => toggleBatch(g.key)} />}
                      {!collapsed &&
                        g.items.map((r) => <ProgressRow key={r.id} r={r} e={ems[r.id]} open={openId === r.id} overdue={overdue.get(r.id)} onOpen={() => onOpen(r)} />)}
                    </React.Fragment>
                  );
                })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
