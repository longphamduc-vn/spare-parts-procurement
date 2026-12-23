import React from 'react';
import { ExternalLink } from 'lucide-react';
import { ComponentThumbnail } from '../qcode/ItemThumbnail';
import { InterlockBadges } from '../qcode/ItemBadges';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import type { AgendaGroup, StockPicture } from '../../utils/leaderReview';
import { useLanguage } from '../../context/LanguageContext';
import { statusKey } from '../../utils/requisitionStatus';

const muted = 'text-[11px] text-slate-500 dark:text-slate-400';

const StockCell: React.FC<{ label: string; value: number; uom: string; tone?: string; title?: string }> = ({ label, value, uom, tone = '', title }) => (
  <div className="px-2 py-1 rounded-lg bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-700" title={title}>
    <div className="text-[10px] uppercase font-bold text-slate-500 whitespace-nowrap dark:text-slate-400">{label}</div>
    <div className={`font-mono font-bold whitespace-nowrap ${tone}`}>
      {value} <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400">{uom}</span>
    </div>
  </div>
);

/** What is in stock and on the way, next to the quantity asked. */
export const StockStrip: React.FC<{ s: StockPicture }> = ({ s }) => {
  const { t } = useLanguage();
  const onOrderTip = [
    t('leaderSession.leader.stock.onOrderTip'),
    s.poStandby ? t('leaderSession.leader.stock.poWaiting', { n: s.poStandby }) : '',
    s.requestedInEms ? t('leaderSession.leader.stock.requestedInEms', { n: s.requestedInEms }) : '',
  ].filter(Boolean).join(' · ');
  return (
    <div className="flex flex-wrap gap-1.5" aria-label={t('leaderSession.leader.stock.label')}>
      <StockCell label={t('leaderSession.leader.stock.asked')} value={s.asked} uom={s.uom} tone="text-slate-900 dark:text-slate-100" />
      <StockCell label={t('leaderSession.leader.stock.onHand')} value={s.onhand} uom={s.uom} title={t('leaderSession.leader.stock.allocatedTip', { n: s.allocated })} />
      <StockCell label={t('leaderSession.leader.stock.available')} value={s.available} uom={s.uom} tone={s.covers ? 'text-emerald-700 dark:text-emerald-400' : s.available > 0 ? 'text-slate-900 dark:text-slate-100' : 'text-slate-500 dark:text-slate-400'} />
      <StockCell label="WH2" value={s.wh2} uom={s.uom} tone={s.wh2 > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'} title={t('leaderSession.leader.stock.wh2Tip')} />
      <StockCell label={t('leaderSession.leader.stock.waitRepair')} value={s.waitRepair} uom={s.uom} tone={s.waitRepair > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'} />
      <StockCell label={t('leaderSession.leader.stock.onOrder')} value={s.onOrder} uom={s.uom} tone={s.onOrder > 0 ? 'text-sky-600' : 'text-slate-500 dark:text-slate-400'} title={onOrderTip} />
      <StockCell
        label={t('leaderSession.leader.stock.otherRequests')}
        value={s.otherOpenQty}
        uom={s.uom}
        tone={s.otherOpenQty > 0 ? 'text-sky-600' : 'text-slate-500 dark:text-slate-400'}
        title={s.otherOpen.map((o) => `${o.code} ${o.quantity} (${t(statusKey(o.status))})`).join(' · ') || t('leaderSession.leader.none')}
      />
    </div>
  );
};

/** Part card shown when an agenda item is opened: picture, master data, interlocks, stock detail and other requests. */
export const ItemCard: React.FC<{ g: AgendaGroup; item: NexacroItemInfo | null; stock: StockPicture | null; onPreview: (i: NexacroItemInfo) => void }> = ({ g, item, stock, onPreview }) => {
  const { t } = useLanguage();
  if (!item) return <p className={muted}>{t('leaderSession.leader.notInCatalog', { code: g.itemCode ?? g.key })}</p>;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[auto_1fr_1fr] gap-4 text-xs">
      <div className="space-y-1">
        <ComponentThumbnail item={item} onPreview={onPreview} />
        <button type="button" onClick={() => onPreview(item)} className="text-[11px] text-blue-600 hover:underline">
          {t('leaderSession.leader.largerPicture')}
        </button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <dt className="text-slate-500 dark:text-slate-400">{t('leaderSession.leader.card.description')}</dt>
        <dd>{item.description}</dd>
        <dt className="text-slate-500 dark:text-slate-400">{t('leaderSession.leader.card.makerModel')}</dt>
        <dd>{item.maker} · {item.model}</dd>
        <dt className="text-slate-500 dark:text-slate-400">{t('leaderSession.leader.card.groupVendor')}</dt>
        <dd>{item.catalog_group} · {item.vendor_name}</dd>
        <dt className="text-slate-500 dark:text-slate-400">{t('leaderSession.leader.card.price')}</dt>
        <dd className="font-mono">${item.unit_price_sp.toFixed(2)} / ${item.unit_price_spr.toFixed(2)} · MOQ {item.min_order_qty || 1}</dd>
        {item.stock_department && (
          <>
            <dt className="text-slate-500 dark:text-slate-400">{t('leaderSession.leader.card.stockDept')}</dt>
            <dd>{item.stock_department}</dd>
          </>
        )}
        <dt className="text-slate-500 dark:text-slate-400">{t('leaderSession.leader.card.interlocks')}</dt>
        <dd>
          <InterlockBadges item={item} max={6} />
          {item.hold_reason && <div className="text-amber-700 dark:text-amber-300">{item.hold_reason}</div>}
        </dd>
        {item.fdm_url && (
          <>
            <dt className="text-slate-500 dark:text-slate-400">{t('leaderSession.leader.card.drawing')}</dt>
            <dd>
              <a href={item.fdm_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:underline">
                <ExternalLink className="w-3 h-3" /> {t('leaderSession.leader.card.cad')}
              </a>
            </dd>
          </>
        )}
      </dl>
      {stock && (
        <div className="space-y-2">
          <div className="font-bold text-slate-700 dark:text-slate-200">{t('leaderSession.leader.card.stockIncoming')}</div>
          <table className="w-full">
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {[
                [t('leaderSession.leader.stock.onHand'), stock.onhand],
                [`  ${t('leaderSession.leader.row.allocated')}`, stock.allocated],
                [`  ${t('leaderSession.leader.row.available')}`, stock.available],
                [t('leaderSession.leader.row.wh2'), stock.wh2],
                [t('leaderSession.leader.row.waitRepair'), stock.waitRepair],
                [t('leaderSession.leader.row.onPo'), stock.onOrder],
                [t('leaderSession.leader.row.poWaiting'), stock.poStandby],
                [t('leaderSession.leader.row.requestedInEms'), stock.requestedInEms],
              ].map(([k, v]) => (
                <tr key={k as string}>
                  <td className="py-0.5 text-slate-500 whitespace-pre dark:text-slate-400">{k}</td>
                  <td className="py-0.5 text-right font-mono">{v} {stock.uom}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div>
            <div className="font-bold text-slate-700 dark:text-slate-200">{t('leaderSession.leader.card.otherOpen')}</div>
            {stock.otherOpen.length ? (
              <ul className="font-mono text-[11px]">
                {stock.otherOpen.map((o) => (
                  <li key={o.code}>
                    {o.code} · {o.quantity} {stock.uom} · {t(statusKey(o.status))} · <span className="font-sans">{o.requestor}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={muted}>{t('leaderSession.leader.none')}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Leader review held offline as one meeting: LEC prepares the agenda of every
 * requisition waiting for the leader (over purchases already marked in the LEC
 * review), presents it, then records the meeting at once. Every requisition is
 * approved unless an exception is entered. Each part shows its picture, the
 * processes it is asked for, and what is already in stock or on the way.
 */
