import React from 'react';
import { AlertTriangle, Layers2, User } from 'lucide-react';
import { labelClass } from '../common/Drawer';
import { useLanguage } from '../../context/LanguageContext';
import type { RequisitionItem } from '../../types/requisition';
import { deliveryRisk, effectiveUsagePlan, type Stage } from '../../utils/progress';
import { StageIcon } from './StageIcon';
import { dash, linesOf, money } from './progressFormat';
import { justificationTexts } from '../../utils/purchaseReasons';


const STAGE_BOX = {
  done: 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20',
  failed: 'border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20',
  current: 'border-blue-400 dark:border-blue-700 bg-blue-50/50 dark:bg-blue-950/20',
} as const;

/** ETA after (or close to) the usage start. */
export const DeliveryRiskBanner: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const { t } = useLanguage();
  const risk = deliveryRisk(req);
  const start = effectiveUsagePlan(req).start;
  if (risk === 'LATE')
    return (
      <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0" /> {t('progressDetail.drawer.late', { eta: req.eta ?? '', start: start ?? '' })}
      </div>
    );
  if (risk === 'TIGHT')
    return (
      <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 flex gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0" /> {t('progressDetail.drawer.tight', { eta: req.eta ?? '', start: start ?? '' })}
      </div>
    );
  return null;
};

/** Horizontal 5-step lifecycle timeline; the line summary opens the details tab. */
export const StageTimeline: React.FC<{ req: RequisitionItem; stages: Stage[]; onDetails: () => void }> = ({ req, stages, onDetails }) => {
  const { t } = useLanguage();
  const lines = linesOf(req);
  return (
    <section>
      <div className="flex items-center justify-between mb-1.5">
        <h4 className={labelClass}>{t('progress.timelineTitle', 'Progress')}</h4>
        <button type="button" onClick={onDetails} className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline">
          {req.processStep ?? '—'} · {lines.length ? lines.join(', ') : '—'} · {req.machineName ?? '—'} →
        </button>
      </div>
      <ol className="grid grid-cols-2 sm:grid-cols-5 gap-1.5" aria-label={t('progressDetail.drawer.timeline')}>
        {stages.map((s) => (
          <li
            key={s.key}
            className={`p-2 rounded-lg border ${s.state in STAGE_BOX ? STAGE_BOX[s.state as keyof typeof STAGE_BOX] : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30 opacity-75'}`}
          >
            <div className="flex items-center gap-1.5 font-semibold text-[11px]">
              <StageIcon stage={s} size="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{s.label}</span>
            </div>
            <div className="mt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">{s.date ?? '—'}</div>
            {s.detail && (
              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={s.detail}>
                {s.detail}
              </div>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
};

const Card: React.FC<{ title: React.ReactNode; blue?: boolean; children: React.ReactNode }> = ({ title, blue, children }) => (
  <div
    className={`p-3 rounded-xl space-y-1 border ${blue ? 'bg-blue-50/70 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900/60' : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'}`}
  >
    <div className="font-bold flex items-center gap-1.5">{title}</div>
    {children}
  </div>
);

const CostCard: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const { t } = useLanguage();
  const qty = req.approvedQuantity ?? req.quantity;
  return (
    <Card title={t('progressDetail.drawer.costTitle')}>
      <div>
        {t('progressDetail.drawer.unitPrice')} <span className="font-mono">{money(req.estimatedPrice)}</span> · {t('progressDetail.drawer.requested')}{' '}
        <span className="font-mono">
          {req.quantity} {req.unit}
        </span>{' '}
        · {t('progressDetail.drawer.approved')}{' '}
        <span className="font-mono">
          {qty} {req.unit}
        </span>{' '}
        · {t('progressDetail.drawer.estTotal')} <span className="font-mono font-bold">{money(qty * req.estimatedPrice)}</span>
      </div>
      <div>
        {t('progressDetail.drawer.strategy')} <b>{req.procurementStrategy ? t(`progressDetail.cost.strategy.${req.procurementStrategy}`) : '—'}</b>
        {req.costSavingUSD ? <span className="text-emerald-700 font-semibold dark:text-emerald-400"> · {t('progressDetail.drawer.saves', { amount: money(req.costSavingUSD) })}</span> : null}
      </div>
      {req.overPurchase && <div className="text-amber-700 dark:text-amber-300 font-semibold">{t('progressDetail.drawer.over', { reason: req.overPurchaseReason ?? '' })}</div>}
      {req.substituteCode && (
        <div className="text-slate-600 dark:text-slate-300">
          {t('progressDetail.drawer.substitute', { bought: req.itemCode ?? '', instead: req.substituteCode, type: req.substituteType ?? 'CUSTOM' })}
          {req.substituteReason && ` — ${req.substituteReason}`}
        </div>
      )}
    </Card>
  );
};

/** Requestor, lines and equipment, quantity, cost and the field change log. */
export const RequisitionDetailsTab: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const { t } = useLanguage();
  const lines = linesOf(req);
  const why = justificationTexts(req, t);
  return (
    <div className="space-y-3 text-xs">
      <Card
        blue
        title={
          <>
            <User className="w-3.5 h-3.5 text-blue-600" /> {t('progressDetail.drawer.requestorTitle')}
          </>
        }
      >
        <div>
          <span className="font-mono font-bold">{dash(req.requestorEmployeeId)}</span> · {req.requestorName || req.requestedBy}
        </div>
        <div className="text-slate-500 dark:text-slate-400">
          {req.department} · {t('progressDetail.drawer.created', { date: req.createdAt.slice(0, 10) })}
        </div>
        {req.batchId && (
          <div className="text-slate-500 dark:text-slate-400">
            {t('progressDetail.drawer.batch')} <span className="font-mono font-semibold">{req.batchId}</span>
          </div>
        )}
        {(req.emsPrvNo || req.systemRequestId) && (
          <div className="text-slate-500 dark:text-slate-400">
            {t('progressDetail.drawer.emsRef')} <span className="font-mono">{req.emsPrvNo ?? req.systemRequestId}</span>
          </div>
        )}
      </Card>
      <Card
        title={
          <>
            <Layers2 className="w-3.5 h-3.5 text-indigo-600" /> {t('progressDetail.drawer.processTitle')}
          </>
        }
      >
        <div>
          {t('progressDetail.drawer.process')} <b>{dash(req.processStep)}</b> · {t('progressDetail.drawer.lines')} <b>{lines.length ? lines.join(', ') : '—'}</b>
        </div>
        <div>
          {t('progressDetail.drawer.path')} <b>{dash(req.machineName)}</b> › {dash(req.ebomUnitCode)} › {dash(req.ebomAssemblyCode)}
        </div>
        <div>
          {/* Older requisitions still carry an EM No; new ones take none. */}
          {req.ebomEmNo && <>EM No: <b className="font-mono">{req.ebomEmNo}</b></>}
          {req.ebomLifespan && <span className="text-slate-500 dark:text-slate-400"> · {t('progressDetail.drawer.lifespan', { value: req.ebomLifespan })}</span>}
        </div>
      </Card>
      <Card title={t('progressDetail.drawer.qtyTitle')}>
        <div>
          {t('progressDetail.drawer.demand')} <b>{dash(req.demandType)}</b> · {t('progressDetail.drawer.priority')} <b>{req.priority}</b>
        </div>
        <div>
          {t('progressDetail.drawer.formula')} <span className="font-mono">{dash(req.quantityLogicText)}</span>
        </div>
        <div>
          {t('purchaseReason.drawer.reason')}: <b>{dash(why.reason)}</b>
          {why.reference && <> · <span className="font-mono">{why.reference}</span></>}
        </div>
        {why.whyNew && <div>{t('purchaseReason.drawer.whyNew')}: {why.whyNew}</div>}
        <div>{t('progressDetail.drawer.problem', { text: dash(req.problemDescription) })}</div>
        <div>
          {t('progressDetail.drawer.lineStatus', { text: dash(req.currentSituation) })}
          {req.lineRunningStatus && ` (${t(`progressDetail.drawer.running.${req.lineRunningStatus}`)})`}
        </div>
        <div>{t('progressDetail.drawer.buffer', { qty: dash(req.bufferQuantityOnLine) })}</div>
      </Card>
      <CostCard req={req} />
      {req.changeLog && req.changeLog.length > 0 && (
        <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="font-bold">{t('progressDetail.drawer.changeLog', { n: req.changeLog.length })}</div>
          <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
            {req.changeLog.map((c, idx) => (
              <li key={`${c.at}-${c.field}-${idx}`}>
                <span className="font-mono text-slate-500 dark:text-slate-400">{c.at.slice(0, 10)}</span> · {t('progressDetail.drawer.rev', { n: c.revision })} · <b>{c.field}</b>: {c.from} → {c.to} ({c.by})
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
