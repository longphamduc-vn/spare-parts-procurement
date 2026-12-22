import React from 'react';
import { Tag } from 'lucide-react';
import { usePermissions } from '../../hooks/usePermissions';
import { buttonClass } from '../common/Drawer';
import { useToast } from '../common/Toast';
import { useLanguage } from '../../context/LanguageContext';
import { useProcurement } from '../../context/ProcurementContext';
import { useReplenishment } from '../../context/ReplenishmentContext';
import type { RequisitionItem } from '../../types/requisition';
import { purchaseEntryFrom, quoteCloseBlock, quotedPriceOf } from '../../utils/requisitionPurpose';
import { money } from './progressFormat';

/** What was asked and what came back: expected quantity, price, date, the purchase made from it. */
const QuoteFacts: React.FC<{ req: RequisitionItem; price: number | undefined }> = ({ req, price }) => {
  const { t } = useLanguage();
  return (
    <dl className="grid grid-cols-2 gap-x-2 gap-y-1">
      <dt className="text-slate-500 dark:text-slate-400">{t('quoteOnly.expectedQty')}</dt>
      <dd className="font-mono">
        {req.quantity} {req.unit}
      </dd>
      {req.quotePurpose && (
        <>
          <dt className="text-slate-500 dark:text-slate-400">{t('quoteOnly.purposeLabel')}</dt>
          <dd>{t(`quoteOnly.purpose.${req.quotePurpose}`)}</dd>
        </>
      )}
      {req.quoteDueDate && (
        <>
          <dt className="text-slate-500 dark:text-slate-400">{t('quoteOnly.dueDate')}</dt>
          <dd className="font-mono">{req.quoteDueDate}</dd>
        </>
      )}
      <dt className="text-slate-500 dark:text-slate-400">{t('quoteOnly.price')}</dt>
      <dd className="font-mono">{price === undefined ? '—' : money(price)}</dd>
      {req.quotedAt && (
        <>
          <dt className="text-slate-500 dark:text-slate-400">{t('quoteOnly.quotedAt')}</dt>
          <dd className="font-mono">{req.quotedAt.slice(0, 10)}</dd>
        </>
      )}
      {req.purchaseRequisitionId && (
        <>
          <dt className="text-slate-500 dark:text-slate-400">{t('quoteOnly.purchase')}</dt>
          <dd className="font-mono">{req.purchaseRequisitionId}</dd>
        </>
      )}
    </dl>
  );
};

/**
 * In place of the delivery section on a quote-only requisition: the price it asks for,
 * LEC's "Close as quoted" once the price is known, then "Create purchase requisition".
 */
export const QuoteOnlySection: React.FC<{ req: RequisitionItem }> = ({ req }) => {
  const { updateStatus, setActiveView } = useProcurement();
  const { cart, addToCart } = useReplenishment();
  const { t } = useLanguage();
  const can = usePermissions();
  const notify = useToast();
  const price = quotedPriceOf(req);
  const block = quoteCloseBlock(req);
  // LEC may close from submission on (skipping review), as the API allows; only a missing price waits.
  const closable = block === null || block === 'noPrice';
  const inCart = cart.some((l) => l.fromQuoteRequisitionId === req.code);

  const close = () => {
    const err = updateStatus(req.id, 'QUOTED');
    if (err) notify(err, { tone: 'warning' });
    else notify(t('quoteOnly.closed', { code: req.code }));
  };

  const createPurchase = () => {
    // One purchase per quote: a line already in purchase prep is opened, not added twice.
    if (!inCart) addToCart([purchaseEntryFrom(req)]);
    setActiveView('purchase-prep');
  };

  return (
    <section className="space-y-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
      <h4 className="font-bold flex items-center gap-1.5">
        <Tag className="w-3.5 h-3.5 text-slate-500" /> {t('quoteOnly.title')}
      </h4>
      <QuoteFacts req={req} price={price} />
      {closable && can.reviewRequisitions && (
        <div className="space-y-1">
          <button type="button" onClick={close} disabled={block !== null} title={block === 'noPrice' ? t('quoteOnly.waitPrice') : undefined} className={buttonClass.primary}>
            {t('quoteOnly.close')}
          </button>
          {block === 'noPrice' && <p className="text-slate-500 dark:text-slate-400">{t('quoteOnly.waitPrice')}</p>}
        </div>
      )}
      {req.status === 'QUOTED' && !req.purchaseRequisitionId && can.registerPurchases && (
        <button type="button" onClick={createPurchase} className={buttonClass.secondary}>
          {inCart ? t('quoteOnly.openPurchase') : t('quoteOnly.createPurchase')}
        </button>
      )}
    </section>
  );
};
