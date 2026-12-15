import React from 'react';
import { AlertTriangle, ExternalLink, Layers2, Link2, RefreshCw, User } from 'lucide-react';
import { usePermissions } from '../../hooks/usePermissions';
import { buttonClass, labelClass } from '../common/Drawer';
import { useToast } from '../common/Toast';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import type { RequisitionItem } from '../../types/requisition';
import { deliveryRisk, effectiveUsagePlan, type EmsPoProgress, type Stage } from '../../utils/progress';
import { StageIcon, type EmsState } from './StageIcon';
import { dash, linesOf, money } from './progressFormat';


const STAGE_BOX = {
  done: 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20',
  failed: 'border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20',
  current: 'border-blue-400 dark:border-blue-700 bg-blue-50/50 dark:bg-blue-950/20',
} as const;

/** ETA after (or close to) the usage start. */
export const DeliveryRiskBanner: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const risk = deliveryRisk(req);
  const start = effectiveUsagePlan(req).start;
  if (risk === 'LATE')
    return (
      <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0" /> ETA {req.eta} is after the planned usage start {start}.
      </div>
    );
  if (risk === 'TIGHT')
    return (
      <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 flex gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0" /> ETA {req.eta} leaves less than 2 days before usage starts ({start}).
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
          {req.processStep ?? '—'} · {lines.length ? lines.join(', ') : '—'} · {req.ebomEmNo ?? 'No EM No'} →
        </button>
      </div>
      <ol className="grid grid-cols-2 sm:grid-cols-5 gap-1.5" aria-label="Delivery timeline">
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

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex justify-between gap-3 py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
    <span className="text-slate-500 dark:text-slate-400">{label}</span>
    <span className="font-medium text-right">{children ?? '—'}</span>
  </div>
);

const EmsData: React.FC<{ req: RequisitionItem; data: EmsPoProgress; canLink: boolean }> = ({ req, data, canLink }) => {
  const { updateRequisition } = useProcurement();
  const notify = useToast();
  return (
    <div>
      <Row label="PRV no">
        <span className="font-mono">{data.prvNo}</span>
      </Row>
      <Row label="EMS status">{`${data.prvStatus} (${data.prvStatusCode})`}</Row>
      <Row label="PO">{data.poNo ? `${data.poNo} · ${data.poDate ?? ''} · ${data.poQty ?? ''} ${req.unit}` : 'Not issued'}</Row>
      <Row label="Received">{data.receivingQty !== undefined ? `${data.receivingQty} ${req.unit} · ${data.receivingDate ?? ''}` : 'Not yet'}</Row>
      <Row label="Delivery confirmed">{data.deliveryConfirmDate}</Row>
      <Row label="Lead time (EMS)">{data.realLeadTimeDays !== undefined ? `${data.realLeadTimeDays} days` : undefined}</Row>
      <Row label="Use date in EMS">{data.scheduledUseDate}</Row>
      {data.poCancelled && <p className="text-rose-600 font-semibold mt-1">PO cancelled in EMS.</p>}
      {data.delayReason && <p className="text-amber-700 mt-1">Delay: {data.delayReason}</p>}
      {!req.emsPrvNo && data.prvNo && canLink && (
        <button
          type="button"
          onClick={() => {
            updateRequisition(req.id, { emsPrvNo: data.prvNo });
            notify(`Linked ${req.code} to EMS ${data.prvNo}`);
          }}
          className={`${buttonClass.secondary} mt-2`}
        >
          <Link2 className="w-3.5 h-3.5" /> Link this PRV to {req.code}
        </button>
      )}
      {req.emsPrvNo && (
        <p className="text-slate-500 mt-1 dark:text-slate-400">
          Linked PRV: <span className="font-mono">{req.emsPrvNo}</span>
        </p>
      )}
    </div>
  );
};

/** EMS purchase status of the requisition, with a refresh and a link to the found PRV. */
export const EmsStatusSection: React.FC<{ req: RequisitionItem; ems: EmsState | undefined; onRefresh: () => void; isOwner: boolean }> = ({ req, ems, onRefresh, isOwner }) => {
  const { policySettings } = useProcurement();
  const { t } = useLanguage();
  const can = usePermissions();
  return (
    <section className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="font-bold flex items-center gap-1.5">
          <ExternalLink className="w-3.5 h-3.5 text-blue-500" /> {t('progress.emsTitle', 'EMS purchase status')}
        </h4>
        <button type="button" onClick={onRefresh} disabled={ems?.loading} className={buttonClass.ghost} title={t('common.refreshFromEms')} aria-label={t('common.refreshFromEms')}>
          <RefreshCw className={`w-3.5 h-3.5 ${ems?.loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      {ems?.error && (
        <p className="text-rose-600 dark:text-rose-400" role="alert">
          {t('progress.emsReadError', { error: ems.error, url: policySettings.emsSimulationUrl })}
        </p>
      )}
      {ems?.loading && !ems.data && <p className="text-slate-500 dark:text-slate-400">{t('progress.emsLoading')}</p>}
      {ems && !ems.loading && !ems.error && !ems.data && <p className="text-slate-500 dark:text-slate-400">{t('progress.emsNoRequest')}</p>}
      {ems?.data && <EmsData req={req} data={ems.data} canLink={can.editDelivery || isOwner} />}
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
  const qty = req.approvedQuantity ?? req.quantity;
  return (
    <Card title={<>Cost, fulfilment &amp; exceptions</>}>
      <div>
        Unit price: <span className="font-mono">{money(req.estimatedPrice)}</span> · Requested:{' '}
        <span className="font-mono">
          {req.quantity} {req.unit}
        </span>{' '}
        · Approved:{' '}
        <span className="font-mono">
          {qty} {req.unit}
        </span>{' '}
        · Est. total: <span className="font-mono font-bold">{money(qty * req.estimatedPrice)}</span>
      </div>
      <div>
        Strategy: <b>{dash(req.procurementStrategy)}</b>
        {req.costSavingUSD ? <span className="text-emerald-700 font-semibold dark:text-emerald-400"> · Saves {money(req.costSavingUSD)}</span> : null}
      </div>
      {req.overPurchase && <div className="text-amber-700 dark:text-amber-300 font-semibold">Over purchase: {req.overPurchaseReason}</div>}
      {req.substituteCode && (
        <div className="text-slate-600 dark:text-slate-300">
          Substitute: bought <span className="font-mono font-bold">{req.itemCode}</span> instead of <span className="font-mono">{req.substituteCode}</span> ({req.substituteType ?? 'CUSTOM'})
          {req.substituteReason && ` — ${req.substituteReason}`}
        </div>
      )}
    </Card>
  );
};

/** Requestor, lines and equipment, quantity, cost and the field change log. */
export const RequisitionDetailsTab: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const lines = linesOf(req);
  return (
    <div className="space-y-3 text-xs">
      <Card
        blue
        title={
          <>
            <User className="w-3.5 h-3.5 text-blue-600" /> Requestor & Batch
          </>
        }
      >
        <div>
          <span className="font-mono font-bold">{dash(req.requestorEmployeeId)}</span> · {req.requestorName || req.requestedBy}
        </div>
        <div className="text-slate-500 dark:text-slate-400">
          {req.department} · Created {req.createdAt.slice(0, 10)}
        </div>
        {req.batchId && (
          <div className="text-slate-500 dark:text-slate-400">
            Batch: <span className="font-mono font-semibold">{req.batchId}</span>
          </div>
        )}
        {(req.emsPrvNo || req.systemRequestId) && (
          <div className="text-slate-500 dark:text-slate-400">
            EMS Ref: <span className="font-mono">{req.emsPrvNo ?? req.systemRequestId}</span>
          </div>
        )}
      </Card>
      <Card
        title={
          <>
            <Layers2 className="w-3.5 h-3.5 text-indigo-600" /> Process, lines &amp; equipment
          </>
        }
      >
        <div>
          Process: <b>{dash(req.processStep)}</b> · Lines: <b>{lines.length ? lines.join(', ') : '—'}</b>
        </div>
        <div>
          Machine › Unit › Assembly: <b>{dash(req.machineName)}</b> › {dash(req.ebomUnitCode)} › {dash(req.ebomAssemblyCode)}
        </div>
        <div>
          EM No: <b className="font-mono">{dash(req.ebomEmNo)}</b>
          {req.ebomLifespan && <span className="text-slate-500 dark:text-slate-400"> · Lifespan {req.ebomLifespan}</span>}
        </div>
      </Card>
      <Card title={<>Quantity &amp; problem</>}>
        <div>
          Demand: <b>{dash(req.demandType)}</b> · Priority: <b>{req.priority}</b>
        </div>
        <div>
          Formula: <span className="font-mono">{dash(req.quantityLogicText)}</span>
        </div>
        <div>Problem: {dash(req.problemDescription)}</div>
        <div>
          Line status: {dash(req.currentSituation)}
          {req.lineRunningStatus && ` (${req.lineRunningStatus})`}
        </div>
        <div>Buffer on line: {dash(req.bufferQuantityOnLine)}</div>
      </Card>
      <CostCard req={req} />
      {req.changeLog && req.changeLog.length > 0 && (
        <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="font-bold">Field change log ({req.changeLog.length})</div>
          <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
            {req.changeLog.map((c, idx) => (
              <li key={`${c.at}-${c.field}-${idx}`}>
                <span className="font-mono text-slate-500 dark:text-slate-400">{c.at.slice(0, 10)}</span> · rev {c.revision} · <b>{c.field}</b>: {c.from} → {c.to} ({c.by})
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
