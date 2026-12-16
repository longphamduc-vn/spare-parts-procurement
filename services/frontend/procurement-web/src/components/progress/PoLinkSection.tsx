import React from 'react';
import { ExternalLink, Link2, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { usePermissions } from '../../hooks/usePermissions';
import type { EmsPoLine, RequisitionPo } from '../../services/emsPoApi';
import type { RequisitionItem } from '../../types/requisition';
import { Badge } from '../common/Badge';
import { buttonClass } from '../common/Drawer';
import { useToast } from '../common/Toast';
import { poErrorText } from '../poTracking/poErrors';
import { formatQty, shownDate, STATUS_LABEL, STATUS_VARIANT } from '../poTracking/poLines';
import type { EmsState } from './StageIcon';

const muted = 'text-slate-500 dark:text-slate-400';

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex justify-between gap-3 py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
    <span className={muted}>{label}</span>
    <span className="font-medium text-right">{children}</span>
  </div>
);

export const PoStatusBadge: React.FC<{ line: EmsPoLine }> = ({ line }) => {
  const { t } = useLanguage();
  return <Badge variant={STATUS_VARIANT[line.status]} size="sm">{t(`poTracking.status.${line.status}`, STATUS_LABEL[line.status])}</Badge>;
};

/** The linked line: its status, PO, the quantity received for this requisition and the price. */
const LinkedLine: React.FC<{ req: RequisitionItem; po: RequisitionPo; line: EmsPoLine }> = ({ req, po, line }) => {
  const { t } = useLanguage();
  const price = line.unit_price === null ? '—' : String(line.unit_price);
  return (
    <div>
      <div className="mb-1"><PoStatusBadge line={line} /></div>
      <Row label={t('progress.po.wo', 'WO')}><span className="font-mono">{line.wo_no}</span></Row>
      <Row label={t('progress.po.prv', 'PRV no')}><span className="font-mono">{line.prv_no || '—'}</span></Row>
      <Row label={t('progress.po.po', 'PO')}>
        {line.po_no ? `${line.po_no} · ${shownDate(line.po_date)}` : t('progress.po.notIssued', 'Not issued')}
      </Row>
      <Row label={t('progress.po.received', 'Received for this request')}>
        {`${formatQty(po.allocated_qty)} / ${formatQty(req.approvedQuantity ?? req.quantity)} ${req.unit} · ${shownDate(line.receiving_date)}`}
      </Row>
      <Row label={t('progress.po.deliveryConfirmed', 'Delivery confirmed')}>{shownDate(line.delivery_confirm_date)}</Row>
      <Row label={t('progress.po.price', 'Unit price')}>
        {line.price_provisional ? t('progress.po.priceProvisional', '{{price}} (PO price, provisional)', { price }) : price}
      </Row>
      {po.shared_with > 1 && (
        <p className={`${muted} mt-1`}>
          {t('progress.po.shared', 'PO {{po}} ({{qty}}) is shared by {{n}} requisitions: the one used first is served first.', {
            po: line.po_no || line.wo_no, qty: formatQty(line.receiving_qty), n: po.shared_with,
          })}
        </p>
      )}
    </div>
  );
};

/** Lines of the code requested since the requisition and linked to none: LEC confirms the right one. */
const Suggestions: React.FC<{ req: RequisitionItem; lines: EmsPoLine[]; onLinked: (line: EmsPoLine) => void }> = ({ req, lines, onLinked }) => {
  const { t } = useLanguage();
  const { updateRequisition } = useProcurement();
  const can = usePermissions();
  const notify = useToast();
  const link = (line: EmsPoLine) => {
    updateRequisition(req.id, { emsWoNo: line.wo_no, emsPrvNo: line.prv_no || req.emsPrvNo });
    onLinked(line);
    notify(t('progress.po.linked', 'Linked {{code}} to {{wo}}.', { code: req.code, wo: line.wo_no }));
  };
  return (
    <div className="space-y-1">
      <p className={muted}>{t('progress.po.suggestions', 'Not linked. EMS PO lines of this code requested since:')}</p>
      <ul className="space-y-1">
        {lines.map((line) => (
          <li key={line.wo_no} className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
            <span className="flex items-center gap-2 min-w-0">
              <span className="font-mono">{line.wo_no}</span>
              <span className={`${muted} truncate`}>{`${line.prv_no || line.po_no || '—'} · ${shownDate(line.request_date)} · ${formatQty(line.request_qty)}`}</span>
              <PoStatusBadge line={line} />
            </span>
            {can.ignoreEmsPo && (
              <button type="button" onClick={() => link(line)} className={buttonClass.secondary}>
                <Link2 className="w-3.5 h-3.5" /> {t('progress.po.link', 'Link')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

interface SectionProps {
  req: RequisitionItem;
  ems: EmsState | undefined;
  onRefresh: () => void;
  onLinked: (line: EmsPoLine) => void;
}

const SectionBody: React.FC<SectionProps> = ({ req, ems, onLinked }) => {
  const { t } = useLanguage();
  if (ems?.error) return <p className="text-rose-600 dark:text-rose-400" role="alert">{poErrorText(t, ems.error)}</p>;
  if (!ems || (ems.loading && !ems.data)) return <p className={muted}>{t('progress.emsLoading', 'Reading the PO status…')}</p>;
  const po = ems.data;
  if (po?.line) return <LinkedLine req={req} po={po} line={po.line} />;
  if (po?.suggestions.length) return <Suggestions req={req} lines={po.suggestions} onLinked={onLinked} />;
  return <p className={muted}>{t('progress.emsNoRequest', 'No EMS PO line is linked, and none of this code was requested since.')}</p>;
};

/** The requisition's EMS PO line (from procurement-api's stored lines), or the lines LEC may link. */
export const EmsStatusSection: React.FC<SectionProps> = (props) => {
  const { t } = useLanguage();
  const loading = Boolean(props.ems?.loading);
  return (
    <section className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="font-bold flex items-center gap-1.5">
          <ExternalLink className="w-3.5 h-3.5 text-blue-500" /> {t('progress.emsTitle', 'EMS purchase status')}
        </h4>
        <button type="button" onClick={props.onRefresh} disabled={loading} className={buttonClass.ghost} title={t('common.refreshFromEms')} aria-label={t('common.refreshFromEms')}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      <SectionBody {...props} />
    </section>
  );
};
