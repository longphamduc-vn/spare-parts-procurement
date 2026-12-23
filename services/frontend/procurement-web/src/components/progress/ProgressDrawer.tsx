import React, { useState } from 'react';
import { Tabs } from '../common/Tabs';
import { ChevronLeft, ChevronRight, ClipboardCheck, Layers2 } from 'lucide-react';
import { Badge } from '../common/Badge';
import { STATUS_BADGE_VARIANT, statusKey } from '../../utils/requisitionStatus';
import { Drawer, buttonClass } from '../common/Drawer';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import type { EmsPoLine } from '../../services/emsPoApi';
import type { RequisitionItem } from '../../types/requisition';
import { deriveStages, progressStatusInfo } from '../../utils/progress';
import { ReviewPanel } from './ReviewPanel';
import { reviewPosition } from '../../utils/review';
import type { EmsState } from './StageIcon';
import { DeliveryRiskBanner, RequisitionDetailsTab, StageTimeline } from './ProgressDrawerSections';
import { EmsStatusSection } from './PoLinkSection';
import { DeliverySection, UsagePlanSection } from './ProgressPlanSections';
import { QuoteOnlySection } from './QuoteOnlySection';
import { isQuoteOnly } from '../../utils/requisitionPurpose';
import { money } from './progressFormat';
import { useDeliveryForm, useUsagePlanForm } from './progressPlanForms';

type DrawerTab = 'TRACKING' | 'DETAILS';

interface Props {
  req: RequisitionItem;
  ems?: EmsState;
  onRefreshEms: () => void;
  /** LEC linked a suggested line: show it until the next read. */
  onLinked: (line: EmsPoLine) => void;
  onClose: () => void;
  position?: { index: number; total: number };
  onStep?: (delta: -1 | 1) => void;
}

/** Status badge, the progress status when it says more, and the over-purchase mark. */
const DrawerTitle: React.FC<{ req: RequisitionItem; statusLabel: string }> = ({ req, statusLabel }) => {
  const { t } = useLanguage();
  return (
    <span className="inline-flex items-center gap-2 flex-wrap">
      <span className="font-mono text-blue-600 dark:text-blue-400">{req.code}</span>
      <Badge variant={STATUS_BADGE_VARIANT[req.status]} size="sm">
        {t(statusKey(req.status))}
      </Badge>
      {statusLabel !== t(statusKey(req.status)) && <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">{statusLabel}</span>}
      {isQuoteOnly(req) && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">{t('reviewList.quoteOnly')}</span>}
      {req.overPurchase && (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">Over · {req.overPurchaseReason}</span>
      )}
    </span>
  );
};

const DrawerSubtitle: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const { customNames } = useReplenishment();
  const qty = req.approvedQuantity ?? req.quantity;
  const itemName = (req.itemCode && customNames[req.itemCode]) || req.customName || req.title;
  const qtySubtitle =
    req.approvedQuantity !== undefined && req.approvedQuantity !== req.quantity ? `${req.approvedQuantity} of ${req.quantity} ${req.unit}` : `${req.quantity} ${req.unit}`;
  return (
    <span className="flex flex-wrap items-center gap-x-1.5">
      {req.itemCode && <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{req.itemCode}</span>}
      {req.itemCode && <span>·</span>}
      <span>{itemName}</span>
      <span>·</span>
      <span>{qtySubtitle}</span>
      <span>·</span>
      <span className="font-mono">{money(qty * req.estimatedPrice)}</span>
      {req.batchId && (
        <>
          <span>·</span>
          <span className="font-mono">{req.batchId}</span>
        </>
      )}
    </span>
  );
};

const DrawerFooter: React.FC<Pick<Props, 'position' | 'onStep' | 'onClose'>> = ({ position, onStep, onClose }) => {
  const { t } = useLanguage();
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-2">
        {position && onStep && (
          <>
            <button type="button" onClick={() => onStep(-1)} disabled={position.index === 0} className={buttonClass.secondary}>
              <ChevronLeft className="w-3.5 h-3.5" /> {t('progress.previous', 'Previous')}
            </button>
            <span className="text-slate-500 dark:text-slate-400">
              {position.index + 1} of {position.total}
            </span>
            <button type="button" onClick={() => onStep(1)} disabled={position.index >= position.total - 1} className={buttonClass.secondary}>
              {t('progress.next', 'Next')} <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
      <button type="button" onClick={onClose} className={buttonClass.secondary}>
        {t('common.close', 'Close')}
      </button>
    </div>
  );
};

export const ProgressDrawer: React.FC<Props> = ({ req, ems, onRefreshEms, onLinked, onClose, position, onStep }) => {
  const { currentUser } = useProcurement();
  const { t } = useLanguage();
  const [tab, setTab] = useState<DrawerTab>('TRACKING');
  // Kept here, not in the sections: what was typed survives a switch to the details tab.
  const plan = useUsagePlanForm(req);
  const delivery = useDeliveryForm(req);

  const isOwner = req.requestorEmployeeId === currentUser.employeeId;
  const isClosed = req.status === 'FULFILLED' || req.status === 'REJECTED' || req.status === 'WITHDRAWN' || req.status === 'QUOTED';
  const stages = deriveStages(req, ems?.data);
  const statusInfo = progressStatusInfo(req, stages, reviewPosition(req, t));
  const statusLabel = statusInfo.labelKey ? t(statusInfo.labelKey, statusInfo.defaultLabel) : statusInfo.defaultLabel;

  return (
    <Drawer
      open
      onClose={onClose}
      width="max-w-2xl"
      title={<DrawerTitle req={req} statusLabel={statusLabel} />}
      subtitle={<DrawerSubtitle req={req} />}
      footer={<DrawerFooter position={position} onStep={onStep} onClose={onClose} />}
    >
      {/* Sticky Drawer Tabs */}
      <div className="sticky -top-4 z-10 -mx-5 -mt-4 mb-4 px-5 py-2 bg-surface dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800">
        <Tabs<DrawerTab>
          variant="segmented"
          ariaLabel={t('progress.sections', 'Progress sections')}
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'TRACKING', label: t('progress.tabTracking', 'Progress & Review'), icon: <ClipboardCheck className="w-3.5 h-3.5" /> },
            { id: 'DETAILS', label: t('progress.tabDetails', 'Part & Details'), icon: <Layers2 className="w-3.5 h-3.5" /> },
          ]}
        />
      </div>

      {tab === 'TRACKING' ? (
        <div className="space-y-4 text-xs">
          <DeliveryRiskBanner req={req} />
          <StageTimeline req={req} stages={stages} onDetails={() => setTab('DETAILS')} />
          <EmsStatusSection req={req} ems={ems} onRefresh={onRefreshEms} onLinked={onLinked} />
          {/* Usage Plan & LEC Delivery side-by-side */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <UsagePlanSection req={req} isOwner={isOwner} plan={plan} />
            {/* A quote-only requisition is never delivered: its price takes the delivery's place. */}
            {isQuoteOnly(req) ? <QuoteOnlySection req={req} /> : <DeliverySection req={req} isClosed={isClosed} delivery={delivery} />}
          </div>
          <ReviewPanel req={req} />
        </div>
      ) : (
        <RequisitionDetailsTab req={req} />
      )}
    </Drawer>
  );
};
