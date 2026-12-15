import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import type { EmsPoLine } from '../../services/emsPoApi';
import { formatSyncTime } from '../../utils/itemSync';
import { LABEL_TEXT, formatQty, shownDate } from './poLines';

const DT = 'text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400';
const DD = 'text-xs text-slate-900 dark:text-slate-100';

/** What EMS says about the line, read only. */
export const LineFacts: React.FC<{ line: EmsPoLine }> = ({ line }) => {
  const { t } = useLanguage();
  const price = line.unit_price === null
    ? '—'
    : `${line.unit_price.toLocaleString('en-US')} · ${line.price_provisional
      ? t('poTracking.provisional', 'PO price, provisional')
      : t('poTracking.issuePrice', 'issue price')}`;
  const facts: [string, React.ReactNode, boolean?][] = [
    [t('poTracking.fact.item', 'Q-Code'), <span title={line.item_desc}>{line.item} · {line.item_desc}</span>],
    [t('poTracking.fact.prv', 'PRV'), line.prv_no || t('poTracking.noPrv', 'No PRV'), true],
    [t('poTracking.fact.poRequest', 'PO request'), line.po_request_no || '—', true],
    [t('poTracking.fact.po', 'PO No / date'), `${line.po_no || '—'} · ${shownDate(line.po_date)}`, true],
    [t('poTracking.fact.vendor', 'Vendor'), line.vendor_name || '—'],
    [t('poTracking.fact.qty', 'Request / PO / received / issued'),
      [line.request_qty, line.po_qty, line.receiving_qty, line.issue_qty].map(formatQty).join(' / '), true],
    [t('poTracking.fact.price', 'Unit price'), price],
    [t('poTracking.fact.dates', 'Requested / delivery / received'),
      [line.request_date, line.delivery_confirm_date, line.receiving_date].map(shownDate).join(' / '), true],
    [t('poTracking.fact.prvStatus', 'PRV status (EMS)'), line.prv_status || '—'],
    [t('poTracking.fact.labels', 'Notes'), line.labels.map((l) => t(`poTracking.label.${l}`, LABEL_TEXT[l])).join(' · ') || '—'],
    [t('poTracking.fact.synced', 'Month / read from EMS'), `${line.block_month} · ${formatSyncTime(line.synced_at)}`, true],
  ];
  return (
    <dl className="grid grid-cols-[11rem_1fr] gap-x-3 gap-y-2">
      {facts.map(([label, value, mono]) => (
        <React.Fragment key={label}>
          <dt className={DT}>{label}</dt>
          <dd className={`${DD} ${mono ? 'font-mono tabular-nums' : ''} break-words`}>{value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
};
