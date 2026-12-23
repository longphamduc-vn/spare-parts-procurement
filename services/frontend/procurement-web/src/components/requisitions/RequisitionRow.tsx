import React from 'react';
import { Calendar, Mail, UserCheck, Zap } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { Badge } from '../common/Badge';
import { CodeCell, DescriptionCell } from '../qcode/table/QCodeCells';
import { GREY_CHIP } from '../qcode/ItemBadges';
import type { ItemOpen } from '../qcode/ItemDetailHost';
import { SourcingStatus } from '../progress/SourcingBlock';
import { ActiveCodeCell, HolderCell, PriceStepsCell, ReadinessCell } from '../progress/LecCheckView';
import { lookupQCode } from '../../data/nexacroItems';
import { STATUS_BADGE_VARIANT, statusKey } from '../../utils/requisitionStatus';
import { isOpenForReview, reviewPosition } from '../../utils/review';
import { requestorText } from '../../utils/reasonGroups';
import { isQuoteOnly } from '../../utils/requisitionPurpose';
import type { OverdueAlert } from '../../utils/overdue';
import type { RequisitionItem } from '../../types';
import { OverdueBadge } from './RequisitionBadges';
import { linesOfReq, monthLabel, money, processText } from './requisitionList';

const td = 'py-2.5 px-3';
const muted = 'text-[10px] text-slate-500 dark:text-slate-400 truncate';
const stop = (e: React.MouseEvent) => e.stopPropagation();

/** Demand reason as its abbreviation only, so the column stays narrow; the full name is in the tooltip. */
const DemandBadge: React.FC<{ code?: string }> = ({ code }) => {
  const { demandReasons } = useProcurement();
  if (!code) return null;
  const reason = demandReasons.find((r) => r.code === code);
  const variant = reason?.priority === 'URGENT' ? 'danger' : reason?.priority === 'HIGH' ? 'warning' : 'neutral';
  return (
    <span title={reason ? `${code} · ${reason.label}` : undefined} aria-label={reason ? `${code} (${reason.label})` : code}>
      <Badge variant={variant} size="sm">
        {code}
      </Badge>
    </span>
  );
};

/** One requisition of the review list; its last column depends on the tab. */
export const RequisitionRow: React.FC<{
  req: RequisitionItem;
  isOpen: boolean;
  checked: boolean;
  canReview: boolean;
  isCheck: boolean;
  isPrep: boolean;
  groupIssue: 'ACTIVE_CODE' | 'QUOTE' | null;
  overdue?: OverdueAlert;
  /** Stop PO reason (Active Code view). */
  stopReason?: string;
  /** Hide duplicate team name under requestor when already grouped by Team. */
  hideTeam?: boolean;
  /** EMS purchaser badge of a code without a price. */
  onOpen: () => void;
  onToggle: () => void;
  /** Open the item's drawing or rename box (the same ones as Part lookup). */
  onOpenItem: (open: ItemOpen | null) => void;
}> = ({ req, isOpen, checked, canReview, isCheck, isPrep, groupIssue, overdue, stopReason, hideTeam, onOpen, onToggle, onOpenItem }) => {
  const { t } = useLanguage();
  const lines = linesOfReq(req);
  const qty = req.approvedQuantity ?? req.quantity;
  const position = reviewPosition(req, t);
  const item = req.itemCode ? lookupQCode(req.itemCode) : null;
  const replaced = req.substituteCode && req.substituteCode !== req.itemCode ? t('reviewList.insteadOf', { code: req.substituteCode }) : '';
  const requestor = req.requestorName || req.requestedBy;
  return (
    <tr
      onClick={onOpen}
      aria-selected={isOpen}
      className={`cursor-pointer ${isOpen ? 'bg-blue-50/70 dark:bg-blue-950/40' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'}`}
    >
      {canReview && (
        <td className="py-2.5 px-2.5 text-center" onClick={stop}>
          <input type="checkbox" aria-label={t('reviewList.selectCode', { code: req.code })} checked={checked} onChange={onToggle} />
        </td>
      )}
      <td className={td}>
        <div className="font-mono font-bold text-slate-900 dark:text-slate-100 truncate">{req.code}</div>
        <div className={`${muted} font-mono tabular-nums`}>{new Date(req.createdAt).toLocaleDateString()}</div>
      </td>
      {item ? (
        <CodeCell item={item} hasDrawing={Boolean(item.image_url || item.fdm_url)} onPreview={() => onOpenItem({ kind: 'preview', item })}>
          {replaced && <div className={muted}>{replaced}</div>}
        </CodeCell>
      ) : (
        <td className={td}>
          <div className="font-mono font-bold text-slate-700 dark:text-slate-300 truncate">{req.itemCode || '—'}</div>
          {replaced && <div className={muted}>{replaced}</div>}
        </td>
      )}
      {item ? (
        <DescriptionCell item={item} customName={req.customName} onEditName={() => onOpenItem({ kind: 'name', item })} />
      ) : (
        <td className={td}>
          <div className="line-clamp-2" title={req.title}>
            {req.customName || req.title}
          </div>
        </td>
      )}
      <td className={td} title={`${req.requestorEmployeeId ?? ''} ${requestor}`.trim()}>
        <div className="truncate">{requestor}</div>
        {!hideTeam && <div className={muted}>{req.department}</div>}
      </td>
      <td className={td}>
        <div className="font-semibold truncate" title={lines.join(', ')}>
          {processText(req.processStep, t)} · {lines.length ? (lines.length > 2 ? t('reviewList.lineCount', { count: lines.length }) : lines.join(', ')) : t('reviewList.noLine')}
        </div>
        <div className={muted} title={req.machineName}>
          {req.machineName || req.ebomEmNo || '—'}
        </div>
      </td>
      <td className={td}>
        <div className="flex items-center gap-1 flex-wrap">
          {!isCheck && <DemandBadge code={req.demandType} />}
          {req.urgent && (
            <span className={GREY_CHIP} title={req.urgentReason}>
              {t('reviewList.urgent')}
            </span>
          )}
          {isQuoteOnly(req) && <span className={GREY_CHIP}>{t('reviewList.quoteOnly')}</span>}
          {!isCheck && !isPrep && <OverdueBadge alert={overdue} />}
          {!isCheck && !isPrep && req.activeCode && req.activeCode.status !== 'ACTIVE' && <SourcingStatus status={req.activeCode.status} label={t('reviewList.activeCode')} />}
          {!isCheck && !isPrep && req.quote && req.quote.status !== 'RECEIVED' && <SourcingStatus status={req.quote.status} label={t('reviewList.price')} />}
          {isCheck && !req.urgent && !isQuoteOnly(req) && !isOpenForReview(req.status) && !req.usageStart && <span className="text-slate-500 dark:text-slate-400">—</span>}
        </div>
        {isPrep && requestorText(req) && (
          <div className={muted} title={requestorText(req)}>
            {requestorText(req)}
          </div>
        )}
        {isCheck && req.usageStart && (
          <div className={`${req.urgent || isQuoteOnly(req) ? `${muted} mt-0.5` : 'text-slate-700 dark:text-slate-300 font-medium'} tabular-nums`}>
            {req.usageStart}
          </div>
        )}
      </td>
      <td className={`${td} text-right font-mono tabular-nums`}>
        {req.approvedQuantity !== undefined && req.approvedQuantity !== req.quantity ? (
          <>
            <div className="font-bold">
              {req.approvedQuantity} {req.unit}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">{t('reviewList.ofQty', { qty: req.quantity })}</div>
          </>
        ) : (
          <div className="font-bold">
            {req.quantity} {req.unit}
          </div>
        )}
      </td>
      <td className={`${td} text-right font-mono tabular-nums`}>
        {req.estimatedPrice > 0 ? (
          <>
            <div className="font-bold">{money(req.estimatedPrice * qty)}</div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
              @ {money(req.estimatedPrice)}
              {req.quote?.status === 'RECEIVED' ? ` · ${t('reviewList.quoted')}` : req.quote ? '' : ` · ${t('reviewList.refPrice')}`}
            </div>
          </>
        ) : (
          <div className="font-sans text-slate-500 dark:text-slate-400">{t('reviewList.noPrice')}</div>
        )}
      </td>
      {isCheck && (
        <td className={td}>
          <HolderCell req={req} overdue={overdue} />
        </td>
      )}
      {isCheck ? (
        <td className={td}>
          {groupIssue === 'QUOTE' ? (
            <PriceStepsCell req={req} />
          ) : groupIssue === 'ACTIVE_CODE' ? (
            <ActiveCodeCell req={req} stopReason={stopReason} />
          ) : (
            <ReadinessCell req={req} />
          )}
          {req.assignedReviewer && <div className={muted}>{t('reviewList.lec', { name: req.assignedReviewer })}</div>}
        </td>
      ) : isPrep ? (
        <td className={td}>
          <div className="flex items-center gap-1 flex-wrap">
            <span className={GREY_CHIP}>{req.reasonGroup || t('reviewList.notGrouped')}</span>
            {req.overPurchase ? (
              <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 truncate" title={req.overPurchaseReason}>
                {req.overPurchaseReason ? t('reviewList.overReason', { reason: req.overPurchaseReason }) : t('reviewList.over')}
              </span>
            ) : (
              <span className="text-[10px] text-slate-500 dark:text-slate-400">{t('reviewList.withinSg')}</span>
            )}
          </div>
          {req.assignedReviewer && <div className={muted}>{t('reviewList.lec', { name: req.assignedReviewer })}</div>}
        </td>
      ) : (
        <td className={td}>
          <div className="flex items-center gap-1.5 min-w-0">
            <Badge variant={STATUS_BADGE_VARIANT[req.status]} size="sm">
              {t(statusKey(req.status))}
            </Badge>
            {position && <span className={muted}>{position}</span>}
          </div>
          <div className="flex items-center gap-1 mt-1 overflow-hidden">
            {req.assignedReviewer && (
              <span className={GREY_CHIP} title={t('reviewList.lec', { name: req.assignedReviewer })}>
                <UserCheck className="w-3 h-3" /> {req.assignedReviewer}
              </span>
            )}
            {req.monthlyAppraisal && (
              <span className={GREY_CHIP}>
                <Calendar className="w-3 h-3" /> {monthLabel(req.monthlyAppraisalMonth)}
              </span>
            )}
            {req.systemRequested && (
              <span className={`${GREY_CHIP} font-mono`}>
                <Zap className="w-3 h-3" /> {req.systemRequestId}
              </span>
            )}
            {req.emailNotified && (
              <span className={GREY_CHIP} title={t('reviewList.notified')}>
                <Mail className="w-3 h-3" />
              </span>
            )}
          </div>
        </td>
      )}
    </tr>
  );
};
