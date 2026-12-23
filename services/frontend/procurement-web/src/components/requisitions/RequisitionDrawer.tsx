import React from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, Layers2, Sparkles, User } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { Tabs } from '../common/Tabs';
import { Badge } from '../common/Badge';
import { Drawer, buttonClass } from '../common/Drawer';
import { ReviewPanel } from '../progress/ReviewPanel';
import { STATUS_BADGE_VARIANT, statusKey } from '../../utils/requisitionStatus';
import { reviewPosition } from '../../utils/review';
import type { fulfilmentOptions } from '../../utils/fulfilment';
import type { RequisitionItem } from '../../types';
import { dash, linesOfReq, money, processText } from './requisitionList';
import { justificationTexts } from '../../utils/purchaseReasons';

export type DrawerTab = 'REVIEW' | 'OPTIONS' | 'DETAILS';

/** A titled group of the Details tab: label / value rows, groups split by a divider (no box in box). */
const DetailGroup: React.FC<{ title: string; icon?: React.ReactNode; children: React.ReactNode }> = ({ title, icon, children }) => (
  <section className="py-3 first:pt-0 space-y-1.5">
    <h4 className="font-bold flex items-center gap-1.5">
      {icon}
      {title}
    </h4>
    <dl className="grid grid-cols-[minmax(8rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1">{children}</dl>
  </section>
);

const Detail: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <>
    <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
    <dd className="min-w-0 break-words">{children}</dd>
  </>
);

/** Side drawer next to the list: the review flow is the same as in Progress tracking. */
export const RequisitionDrawer: React.FC<{
  req: RequisitionItem;
  tab: DrawerTab;
  onTab: (t: DrawerTab) => void;
  onClose: () => void;
  options: ReturnType<typeof fulfilmentOptions>;
  canChooseOption: boolean;
  onChooseOption: (o: ReturnType<typeof fulfilmentOptions>[number]) => void;
  /** Place of the requisition in the shown list, for previous / next. */
  position?: { index: number; total: number };
  onStep: (delta: -1 | 1) => void;
}> = ({ req, tab, onTab, onClose, options, canChooseOption, onChooseOption, position, onStep }) => {
  const { t } = useLanguage();
  const lines = linesOfReq(req);
  const why = justificationTexts(req, t);
  const tabs: { id: DrawerTab; label: string; icon: React.ReactNode }[] = [
    { id: 'REVIEW', label: t('requisitions.drawerReview'), icon: <ClipboardCheck className="w-3.5 h-3.5" /> },
    { id: 'OPTIONS', label: t('requisitions.drawerOptions'), icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'DETAILS', label: t('requisitions.drawerDetails'), icon: <Layers2 className="w-3.5 h-3.5" /> },
  ];
  const position_ = reviewPosition(req, t);
  return (
    <Drawer
      open
      onClose={onClose}
      width="max-w-2xl"
      title={
        <span className="inline-flex items-center gap-2">
          <span className="font-mono text-blue-600 dark:text-blue-400">{req.code}</span>
          <Badge variant={STATUS_BADGE_VARIANT[req.status]} size="sm">
            {t(statusKey(req.status))}
          </Badge>
          {position_ && <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">{position_}</span>}
        </span>
      }
      subtitle={
        <span>
          {req.customName || req.title} · <span className="font-mono">{req.itemCode || '—'}</span> · {req.approvedQuantity ?? req.quantity} {req.unit} ·{' '}
          {req.requestorName || req.requestedBy}
        </span>
      }
      footer={
        position && (
          <div className="flex items-center justify-between text-xs">
            <button type="button" onClick={() => onStep(-1)} disabled={position.index === 0} className={buttonClass.secondary}>
              <ChevronLeft className="w-3.5 h-3.5" /> {t('reviewList.drawer.previous')}
            </button>
            <span className="text-slate-500 dark:text-slate-400">
              {t('reviewList.drawer.position', { index: position.index + 1, total: position.total })}
            </span>
            <button type="button" onClick={() => onStep(1)} disabled={position.index >= position.total - 1} className={buttonClass.secondary}>
              {t('reviewList.drawer.next')} <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )
      }
    >
      <div className="sticky -top-4 z-10 -mx-5 -mt-4 mb-4 px-5 py-2 bg-surface dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800">
        <Tabs<DrawerTab> variant="segmented" ariaLabel={t('requisitions.sections')} active={tab} onChange={onTab} tabs={tabs} />
      </div>

      <div className="text-xs">
        {tab === 'REVIEW' && <ReviewPanel req={req} />}

        {tab === 'OPTIONS' && (
          <div className="space-y-3">
            <p className="text-slate-500 dark:text-slate-400">
              {t('reviewList.drawer.optionsNote', { code: req.itemCode || t('reviewList.drawer.thePart') })}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {options.map((o) => {
                const chosen = req.procurementStrategy === o.id;
                return (
                  <div
                    key={o.id}
                    className={`p-4 rounded-xl border space-y-2 ${
                      chosen ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 ring-2 ring-blue-500/20' : 'border-slate-200 dark:border-slate-800'
                    } ${o.available ? '' : 'opacity-60'}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 dark:text-slate-100">{o.name}</span>
                      {chosen && <CheckCircle2 className="w-4 h-4 text-blue-600" />}
                    </div>
                    <dl className="grid grid-cols-2 gap-y-0.5 text-[11px]">
                      <dt className="text-slate-500 dark:text-slate-400">{t('reviewList.drawer.covers')}</dt>
                      <dd className="font-mono text-right">{o.coveredQty} {req.unit}</dd>
                      <dt className="text-slate-500 dark:text-slate-400">{t('reviewList.drawer.cost')}</dt>
                      <dd className="font-mono text-right">{money(o.cost)}</dd>
                      <dt className="text-slate-500 dark:text-slate-400">{t('reviewList.drawer.leadTime')}</dt>
                      <dd className="text-right">{o.leadTime}</dd>
                      {o.savings > 0 && (
                        <>
                          <dt className="text-emerald-700 font-semibold dark:text-emerald-400">{t('reviewList.drawer.saves')}</dt>
                          <dd className="font-mono text-right text-emerald-700 font-semibold dark:text-emerald-400">{money(o.savings)}</dd>
                        </>
                      )}
                    </dl>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">{o.basis}</p>
                    {canChooseOption && (
                      <button
                        type="button"
                        disabled={!o.available || chosen}
                        onClick={() => onChooseOption(o)}
                        className="w-full py-1 rounded-lg border border-blue-300 text-blue-700 dark:text-blue-300 font-semibold disabled:opacity-40"
                      >
                        {chosen ? t('reviewList.drawer.chosen') : t('reviewList.drawer.useOption')}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'DETAILS' && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            <DetailGroup title={t('reviewList.drawer.requestor')} icon={<User className="w-3.5 h-3.5 text-blue-600" />}>
              <Detail label={t('reviewList.drawer.requestor')}>
                <span className="font-mono">{dash(req.requestorEmployeeId)}</span> · {req.requestorName || req.requestedBy} · {req.department}
              </Detail>
              <Detail label={t('reviewList.drawer.usagePlan')}>
                <span className="font-mono tabular-nums">
                  {dash(req.usageStart)} → {dash(req.usageEnd)}
                </span>
              </Detail>
            </DetailGroup>
            <DetailGroup title={t('reviewList.drawer.where')} icon={<Layers2 className="w-3.5 h-3.5 text-blue-600" />}>
              <Detail label={t('reviewList.drawer.process')}>{processText(req.processStep, t)}</Detail>
              <Detail label={t('reviewList.drawer.lines')}>{lines.length ? lines.join(', ') : '—'}</Detail>
              <Detail label={t('reviewList.drawer.equipment')}>
                {dash(req.machineName)} › {dash(req.ebomUnitCode)} › {dash(req.ebomAssemblyCode)}
              </Detail>
              <Detail label="EM No">
                <span className="font-mono">{dash(req.ebomEmNo)}</span>
              </Detail>
            </DetailGroup>
            <DetailGroup title={t('purchaseReason.section')}>
              <Detail label={t('purchaseReason.drawer.reason')}>{dash(why.reason)}</Detail>
              <Detail label={t('purchaseReason.drawer.whyNew')}>{dash(why.whyNew)}</Detail>
              <Detail label={t('purchaseReason.drawer.reference')}>
                <span className="font-mono">{dash(why.reference)}</span>
              </Detail>
            </DetailGroup>
            <DetailGroup title={t('reviewList.drawer.qtyProblem')}>
              <Detail label={t('reviewList.drawer.formula')}>
                <span className="font-mono">{dash(req.quantityLogicText)}</span>
              </Detail>
              <Detail label={t('reviewList.drawer.problem')}>{dash(req.problemDescription)}</Detail>
              <Detail label={t('reviewList.drawer.situation')}>{dash(req.currentSituation)}</Detail>
              <Detail label={t('reviewList.drawer.buffer')}>{dash(req.bufferQuantityOnLine)}</Detail>
            </DetailGroup>
          </div>
        )}
      </div>
    </Drawer>
  );
};
