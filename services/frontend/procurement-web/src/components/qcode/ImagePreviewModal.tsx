import React from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import type { VerdictResult } from '../../utils/qcodeVerdict';
import { Modal } from '../common/Modal';
import { buttonClass } from '../common/Drawer';
import { DrawingViewer } from './DrawingViewer';
import { VerdictBadge } from './VerdictBadge';

/** The name part of an EMS description ("Pneumatic Cylinder ** CDQ2…, MAKER-03, …" -> "Pneumatic Cylinder"). */
export function shortName(description: string): string {
  const name = description.split('**')[0].trim();
  return name || description.trim();
}

const Fact: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-baseline justify-between gap-3 py-2">
    <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
    <dd className="text-right text-sm font-semibold text-slate-900 dark:text-slate-100">{children}</dd>
  </div>
);

/**
 * A Q-code at a glance: its FDM drawings large (zoom, sheets, download) and, beside them, what a
 * purchase decision needs (verdict, price, stock, lead time, MOQ, full description).
 */
export const ImagePreviewModal: React.FC<{
  item: NexacroItemInfo | null;
  customName?: string;
  /** Blocked / warning / OK, as the Q-Code screen computed it; omitted where it is not known. */
  verdict?: VerdictResult;
  onClose: () => void;
  /** Omit to show the picture only (e.g. in the leader review). */
  onProceedRegistration?: (item: NexacroItemInfo) => void;
  /** Optional position in the list to browse previous / next items without closing the modal. */
  position?: { index: number; total: number };
  onStep?: (delta: -1 | 1) => void;
}> = ({ item, customName, verdict, onClose, onProceedRegistration, position, onStep }) => {
  const { t, language } = useLanguage();
  const { getToken } = useAuth();

  if (!item) return null;
  const uom = item.uom || 'EA';
  const subtitle = [item.maker, item.model, item.catalog_group].filter(Boolean).join(' · ');
  const none = <span className="font-normal text-slate-500 dark:text-slate-400">—</span>;

  return (
    <Modal
      onClose={onClose}
      width="max-w-5xl"
      ariaLabel={`${item.item_code} ${customName || shortName(item.description)}`}
      title={
        <span className="inline-flex flex-wrap items-baseline gap-x-2">
          <span className="font-mono">{item.item_code}</span>
          <span className="truncate">{customName || shortName(item.description)}</span>
        </span>
      }
      subtitle={subtitle || undefined}
      bodyClassName="p-5 grid gap-5 md:grid-cols-[minmax(0,1fr)_19rem]"
      footer={
        <div className="flex flex-wrap items-center gap-2 w-full">
          {item.fdm_url && (
            <a href={item.fdm_url} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">
              <ExternalLink className="w-3.5 h-3.5" /> {t('qcode.preview.openFdm', 'Open in FDM')}
            </a>
          )}
          <div className="ml-auto flex items-center gap-2">
            {position && onStep && position.total > 1 && (
              <span className="inline-flex items-center gap-1 mr-1">
                <button
                  type="button"
                  onClick={() => onStep(-1)}
                  disabled={position.index <= 0}
                  aria-label={t('qcode.grid.prevItem', 'Previous item')}
                  title={t('qcode.grid.prevItem', 'Previous item')}
                  className={`${buttonClass.secondary} !px-2`}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 px-1">
                  {position.index + 1}/{position.total}
                </span>
                <button
                  type="button"
                  onClick={() => onStep(1)}
                  disabled={position.index >= position.total - 1}
                  aria-label={t('qcode.grid.nextItem', 'Next item')}
                  title={t('qcode.grid.nextItem', 'Next item')}
                  className={`${buttonClass.secondary} !px-2`}
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </span>
            )}
            <button type="button" onClick={onClose} className={buttonClass.secondary}>{t('common.close', 'Close')}</button>
            {onProceedRegistration && (
              <button
                type="button"
                onClick={() => {
                  onProceedRegistration(item);
                  onClose();
                }}
                className={buttonClass.primary}
              >
                <Plus className="w-3.5 h-3.5" /> {t('qcode.proceedRequisition', 'Proceed with Requisition')}
              </button>
            )}
          </div>
        </div>
      }
    >
      <DrawingViewer code={item.item_code} token={getToken()} />

      <aside className="space-y-4">
        <dl className="divide-y divide-slate-100 dark:divide-slate-800">
          <Fact label={t('qcode.preview.price', 'Unit price (SP)')}>
            {item.unit_price_sp > 0 ? (
              <span className="font-mono tabular-nums">
                {item.unit_price_sp.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
              </span>
            ) : none}
          </Fact>
          <Fact label={t('qcode.preview.available', 'Available stock')}>
            <span className={`font-mono tabular-nums ${item.available_qty > 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>
              {item.available_qty} {uom}
            </span>
          </Fact>
          <Fact label={t('qcode.preview.onhand', 'On hand')}>
            <span className="font-mono tabular-nums">{item.onhand_qty} {uom}</span>
          </Fact>
          <Fact label={t('qcode.preview.leadTime', 'Lead time')}>
            {item.lead_time_days
              ? <span className="font-mono tabular-nums">{t('qcode.preview.days', '{{n}} days', { n: String(item.lead_time_days) })}</span>
              : none}
          </Fact>
          <Fact label={t('qcode.preview.moq', 'Minimum order')}>
            {item.min_order_qty > 0 ? <span className="font-mono tabular-nums">{item.min_order_qty} {uom}</span> : none}
          </Fact>
          {item.vendor_name && <Fact label={t('qcode.preview.vendor', 'Vendor')}>{item.vendor_name}</Fact>}
        </dl>
        {verdict && verdict.reasons.length > 0 && <VerdictBadge result={verdict} lang={language} />}
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t('qcode.preview.description', 'EMS description')}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300 break-words">{item.description}</p>
        </div>
      </aside>
    </Modal>
  );
};
