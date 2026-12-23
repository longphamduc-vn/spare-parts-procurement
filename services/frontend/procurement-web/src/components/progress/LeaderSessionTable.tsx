import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import { inputClass } from '../common/Drawer';
import { ComponentThumbnail } from '../qcode/ItemThumbnail';
import { ImagePreviewModal } from '../qcode/ImagePreviewModal';
import { lookupQCode, type NexacroItemInfo } from '../../data/nexacroItems';
import type { RequisitionItem, StageOutcome } from '../../types/requisition';
import {
  linesText,
  reasonGroupOf,
  requestDetails,
  type AgendaFlag,
  type AgendaGroup,
  type AgendaGrouping,
  type AgendaSection,
  type SessionDecision,
  type StockPicture,
} from '../../utils/leaderReview';
import { ItemCard, StockStrip } from './LeaderSessionParts';
import { muted, processLabel, toggled, usd } from './leaderSessionFormat';

// Labels: progress.table.outcome.<id> and progress.table.line.<status>.
const OUTCOMES: StageOutcome[] = ['APPROVE', 'CHANGES', 'REJECT'];
const LINE_STATUS: Record<NonNullable<RequisitionItem['lineRunningStatus']>, string | null> = {
  NORMAL: null,
  DEGRADED: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  STALLED: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
};
/** Flags that point at stock are shown in blue, the others in amber. */
const FLAG_STYLE: Partial<Record<AgendaFlag, string>> = {
  STOCK_COVERS: 'bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  ON_ORDER: 'bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200 dark:border-sky-800',
};
const COLS = 11;
const th = 'p-2 text-left font-bold whitespace-nowrap';
const processChip = 'px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300';

/** The session's decisions and the request rows the LEC has opened; the panel owns both. */
export interface SessionRows {
  decisions: Record<string, SessionDecision>;
  onDecision: (id: string, patch: Partial<SessionDecision>) => void;
  excluded: ReadonlySet<string>;
  onToggleExcluded: (id: string) => void;
  openReqs: ReadonlySet<string>;
  onToggleReq: (id: string) => void;
  canRecord: boolean;
  demandLabel: (code: string) => string;
  groupLabel: (group: string) => string;
}

const SectionRow: React.FC<{ sec: AgendaSection; grouping: AgendaGrouping; groupLabel: (g: string) => string }> = ({ sec, grouping, groupLabel }) => {
  const { t } = useLanguage();
  return (
    <tr className="bg-indigo-50 dark:bg-indigo-950/40 border-t-4 border-indigo-200 dark:border-indigo-900" data-section={sec.key}>
      <td className="p-2" colSpan={COLS}>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-sm font-black text-indigo-900 dark:text-indigo-200">{grouping === 'PROCESS' ? processLabel(sec.key, t) : groupLabel(sec.key)}</span>
          <span className={`${muted} font-mono`}>
            {sec.agenda.length} {t('lecOverview.itemsCount')} · {sec.requisitions.length} {t('lecOverview.requestsCount')} · {usd(sec.amount)}
          </span>
          {sec.overReasons.length > 0 && (
            <span className="text-[11px] text-amber-700 dark:text-amber-300">
              {t('lecOverview.overPurchase')}: {sec.overReasons.map((o) => `${o.reason} ×${o.count}`).join(' · ')}
            </span>
          )}
        </div>
      </td>
    </tr>
  );
};

/** The item line of an agenda group: picture, name, processes, flags and stock; opens the item card. */
const AgendaItemRows: React.FC<{
  g: AgendaGroup;
  stock: StockPicture | null;
  open: boolean;
  onToggle: () => void;
  onPreview: (item: NexacroItemInfo) => void;
}> = ({ g, stock, open, onToggle, onPreview }) => {
  const { t } = useLanguage();
  const { customNames } = useReplenishment();
  const item = g.itemCode ? lookupQCode(g.itemCode) : null;
  const processes = [...new Set(g.requisitions.map((r) => r.processStep).filter((p): p is string => Boolean(p)))];
  return (
    <>
      <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/30">
        <td className="p-2 align-middle">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={t(open ? 'leaderSession.table.close' : 'leaderSession.table.open', { code: g.itemCode ?? g.key })}
            className="text-slate-500 hover:text-blue-600 dark:text-slate-400"
          >
            {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        </td>
        <td className="p-2" colSpan={COLS - 1}>
          <div className="flex flex-wrap items-start gap-3">
            {item && <ComponentThumbnail item={item} size="sm" onPreview={onPreview} />}
            <div className="min-w-[14rem] flex-1 space-y-1">
              <div>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{g.itemCode ?? '—'}</span>{' '}
                <span className="text-slate-700 dark:text-slate-200 font-semibold">{(g.itemCode && customNames[g.itemCode]) || g.title}</span>
                <span className={`${muted} ml-2 font-mono`}>
                  {g.quantity} {g.unit} · {usd(g.amount)} · {g.requisitions.length} request{g.requisitions.length > 1 ? 's' : ''}
                </span>
              </div>
              {item && (
                <div className={muted}>
                  {item.maker} · {item.model} · {item.catalog_group}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1">
                {processes.map((p) => (
                  <span key={p} className={processChip}>
                    {processLabel(p, t)}
                  </span>
                ))}
                {g.flags.map((f) => (
                  <span
                    key={f}
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold border ${
                      FLAG_STYLE[f] ?? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                    }`}
                  >
                    {f !== 'SEVERAL_REQUESTS' && <AlertTriangle className="w-3 h-3" />}
                    {t(`leaderSession.flag.${f}`)}
                  </span>
                ))}
              </div>
            </div>
            {stock ? <StockStrip s={stock} /> : <span className={muted}>{t('leaderSession.table.noStock')}</span>}
          </div>
        </td>
      </tr>
      {open && (
        <tr className="bg-slate-50/40 dark:bg-slate-800/20">
          <td />
          <td className="p-3" colSpan={COLS - 1}>
            <ItemCard g={g} item={item} stock={stock} onPreview={onPreview} />
          </td>
        </tr>
      )}
    </>
  );
};

/** The leader's decision on one request: outcome, approved quantity and feedback. */
const DecisionCell: React.FC<{ r: RequisitionItem; qty: number; enabled: boolean; rows: SessionRows }> = ({ r, qty, enabled, rows }) => {
  const { t } = useLanguage();
  const d = rows.decisions[r.id] ?? { outcome: 'APPROVE' as const };
  const needsNote = d.outcome !== 'APPROVE' || (d.approvedQty !== undefined && d.approvedQty !== qty);
  const qtyDiff = d.outcome === 'APPROVE' && d.approvedQty !== undefined ? d.approvedQty - qty : 0;
  return (
    <td className="p-2">
      <div className="flex items-center gap-1.5 whitespace-nowrap">
        <select
          aria-label={t('leaderSession.table.decisionFor', { code: r.code })}
          value={d.outcome}
          onChange={(e) => rows.onDecision(r.id, { outcome: e.target.value as StageOutcome })}
          className={`${inputClass} w-24 py-1 text-xs`}
          disabled={!enabled}
        >
          {OUTCOMES.map((o) => (
            <option key={o} value={o}>
              {t(`leaderSession.table.outcome.${o}`)}
            </option>
          ))}
        </select>
        {d.outcome === 'APPROVE' && (
          <input
            type="number"
            aria-label={t('leaderSession.table.approvedQtyFor', { code: r.code })}
            min={1}
            value={d.approvedQty ?? qty}
            onChange={(e) => rows.onDecision(r.id, { approvedQty: Number(e.target.value) })}
            className={`${inputClass} w-14 py-1 text-xs font-mono ${qtyDiff !== 0 ? 'border-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/30' : ''}`}
            disabled={!enabled}
          />
        )}
        {qtyDiff !== 0 && (
          <span
            className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
              qtyDiff > 0 ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
            }`}
          >
            {qtyDiff > 0 ? `+${qtyDiff}` : qtyDiff}
          </span>
        )}
        <input
          aria-label={t('leaderSession.table.feedbackFor', { code: r.code })}
          value={d.note ?? ''}
          onChange={(e) => rows.onDecision(r.id, { note: e.target.value })}
          placeholder={t(needsNote ? 'leaderSession.table.feedbackRequired' : 'leaderSession.table.feedback')}
          className={`${inputClass} w-32 py-1 text-xs ${needsNote && !d.note?.trim() ? 'border-amber-400' : ''}`}
          disabled={!enabled}
        />
      </div>
    </td>
  );
};

/** Problem, line situation and buffer of a request; the whole text when its details are open. */
const ProblemCell: React.FC<{ r: RequisitionItem; open: boolean }> = ({ r, open }) => {
  const { t } = useLanguage();
  const statusCls = r.lineRunningStatus ? LINE_STATUS[r.lineRunningStatus] : null;
  return (
    <td className="p-2">
      <div className={`text-slate-800 dark:text-slate-200 ${open ? '' : 'line-clamp-2'}`} title={r.problemDescription || undefined}>
        {r.problemDescription || '—'}
      </div>
      <div className={`${muted} mt-0.5 ${open ? '' : 'line-clamp-1'}`} title={r.currentSituation || undefined}>
        {statusCls && <span className={`mr-1 px-1 rounded text-[10px] font-semibold ${statusCls}`}>{t(`leaderSession.table.line.${r.lineRunningStatus}`)}</span>}
        {r.currentSituation}
        {r.bufferQuantityOnLine !== undefined && (
          <>
            {' '}
            · buffer {r.bufferQuantityOnLine} {r.unit}
          </>
        )}
      </div>
    </td>
  );
};

/** One request of an agenda group, and its full details when opened. */
const RequestRows: React.FC<{ r: RequisitionItem; rows: SessionRows }> = ({ r, rows }) => {
  const { t } = useLanguage();
  const included = !rows.excluded.has(r.id);
  const qty = r.approvedQuantity ?? r.quantity;
  const reqOpen = rows.openReqs.has(r.id);
  return (
    <>
      <tr className={`border-t border-slate-100 dark:border-slate-800 ${included ? '' : 'opacity-50'}`}>
        <td className="p-2 text-center">
          <input type="checkbox" aria-label={t('leaderSession.table.include', { code: r.code })} checked={included} onChange={() => rows.onToggleExcluded(r.id)} disabled={!rows.canRecord} />
        </td>
        <td className="p-2 whitespace-nowrap">
          <div className="font-mono">{r.code}</div>
          <div className={muted}>{r.requestorName || r.requestedBy}</div>
          <button type="button" onClick={() => rows.onToggleReq(r.id)} aria-expanded={reqOpen} className="text-[11px] text-blue-600 hover:underline">
            {t(reqOpen ? 'leaderSession.table.hideDetails' : 'leaderSession.table.allDetails')}
          </button>
        </td>
        <td className="p-2">
          <div className="font-semibold">{rows.groupLabel(reasonGroupOf(r))}</div>
          <div className={muted}>
            {r.demandType ? `Requestor: ${rows.demandLabel(r.demandType)}` : '—'} · {r.priority}
          </div>
        </td>
        <td className="p-2 whitespace-nowrap">
          <span className={processChip}>{processLabel(r.processStep, t)}</span>
        </td>
        <td className="p-2">
          <div className="whitespace-nowrap">{linesText(r) || '—'}</div>
          <div className={`${muted} font-mono`}>{r.ebomEmNo ?? '—'}</div>
          {(r.machineName || r.ebomUnitCode || r.ebomAssemblyCode) && (
            <div className={muted}>{[r.machineName, r.ebomUnitCode, r.ebomAssemblyCode].filter(Boolean).join(' › ')}</div>
          )}
        </td>
        <ProblemCell r={r} open={reqOpen} />
        <td className="p-2 text-right whitespace-nowrap">
          <div className="font-mono font-semibold">
            {qty} {r.unit}
          </div>
          {r.quantityLogicText && <div className={`${muted} font-mono`}>{r.quantityLogicText}</div>}
        </td>
        <td className="p-2 whitespace-nowrap">
          <div className="font-mono">{r.usageStart ?? '—'}</div>
          {r.usageEnd && <div className={`${muted} font-mono`}>→ {r.usageEnd}</div>}
        </td>
        <td className="p-2 text-right font-mono whitespace-nowrap">{usd(qty * (r.estimatedPrice || 0))}</td>
        <td className="p-2 whitespace-nowrap">
          {r.overPurchase ? (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              {t('leaderSession.table.overWith', { reason: r.overPurchaseReason ?? '' })}
            </span>
          ) : (
            <span className="text-slate-300">—</span>
          )}
        </td>
        <DecisionCell r={r} qty={qty} enabled={rows.canRecord && included} rows={rows} />
      </tr>
      {reqOpen && (
        <tr className={included ? '' : 'opacity-50'}>
          <td />
          <td className="px-2 pb-3" colSpan={COLS - 1}>
            <dl
              className="grid grid-cols-[auto_1fr] sm:grid-cols-[auto_1fr_auto_1fr] gap-x-3 gap-y-0.5 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50"
              aria-label={t('leaderSession.table.detailsOf', { code: r.code })}
            >
              {requestDetails(r, rows.demandLabel, t).map((x) => (
                <React.Fragment key={x.label}>
                  <dt className="text-slate-500 whitespace-nowrap dark:text-slate-400">{x.label}</dt>
                  <dd className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap">{x.value || '—'}</dd>
                </React.Fragment>
              ))}
            </dl>
          </td>
        </tr>
      )}
    </>
  );
};

/** The agenda: sections, item lines and the requests under each, with open-all toggles above. */
export const LeaderSessionTable: React.FC<{
  sections: AgendaSection[];
  grouping: AgendaGrouping;
  /** Requests the "show all details" toggle opens. */
  visibleQueue: RequisitionItem[];
  onOpenReqs: (ids: Set<string>) => void;
  stockOf: (g: AgendaGroup) => StockPicture | null;
  rows: SessionRows;
}> = ({ sections, grouping, visibleQueue, onOpenReqs, stockOf, rows }) => {
  const { t } = useLanguage();
  const { customNames } = useReplenishment();
  const [openItems, setOpenItems] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<NexacroItemInfo | null>(null);
  const fullAgenda = sections.flatMap((sec) => sec.agenda);
  const allOpen = fullAgenda.length > 0 && fullAgenda.every((g) => openItems.has(g.key));

  return (
    <>
      <div className="flex justify-end gap-3 text-xs">
        <button type="button" onClick={() => setOpenItems(allOpen ? new Set() : new Set(fullAgenda.map((g) => g.key)))} className="font-semibold text-blue-600 hover:underline">
          {t(allOpen ? 'leaderSession.table.closeAll' : 'leaderSession.table.openAll')}
        </button>
        <button
          type="button"
          onClick={() => onOpenReqs(rows.openReqs.size ? new Set() : new Set(visibleQueue.map((r) => r.id)))}
          className="text-slate-500 hover:underline dark:text-slate-400"
        >
          {t(rows.openReqs.size ? 'leaderSession.table.hideReqDetails' : 'leaderSession.table.showReqDetails')}
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-xs align-top">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500 dark:text-slate-400">
            <tr>
              <th className="p-2 w-8">
                <span className="sr-only">{t('leaderSession.table.col.inSession')}</span>
              </th>
              <th className={th}>{t('leaderSession.table.col.requisition')}</th>
              <th className={th}>{t('leaderSession.table.col.reasonGroup')}</th>
              <th className={th}>{t('leaderSession.table.col.process')}</th>
              <th className={th}>{t('leaderSession.table.col.line')}</th>
              <th className={`${th} min-w-[16rem]`}>{t('leaderSession.table.col.problem')}</th>
              <th className={`${th} text-right`}>{t('leaderSession.table.col.qty')}</th>
              <th className={th}>{t('leaderSession.table.col.usage')}</th>
              <th className={`${th} text-right`}>{t('leaderSession.table.col.amount')}</th>
              <th className={th}>{t('leaderSession.table.col.over')}</th>
              <th className={th}>{t('leaderSession.table.col.decision')}</th>
            </tr>
          </thead>
          <tbody>
            {sections.map((sec) => (
              <React.Fragment key={`sec-${sec.key}`}>
                {grouping !== 'ITEM' && <SectionRow sec={sec} grouping={grouping} groupLabel={rows.groupLabel} />}
                {sec.agenda.map((g) => (
                  <React.Fragment key={`${sec.key}|${g.key}`}>
                    <AgendaItemRows g={g} stock={stockOf(g)} open={openItems.has(g.key)} onToggle={() => setOpenItems((s) => toggled(s, g.key))} onPreview={setPreview} />
                    {g.requisitions.map((r) => (
                      <RequestRows key={r.id} r={r} rows={rows} />
                    ))}
                  </React.Fragment>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {preview && <ImagePreviewModal item={preview} customName={customNames[preview.item_code]} onClose={() => setPreview(null)} />}
    </>
  );
};
