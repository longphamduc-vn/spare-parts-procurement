import React from 'react';
import { ExternalLink } from 'lucide-react';
import { ComponentThumbnail } from '../qcode/ItemThumbnail';
import { InterlockBadges } from '../qcode/ItemBadges';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import type { AgendaGroup, StockPicture } from '../../utils/leaderReview';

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
export const StockStrip: React.FC<{ s: StockPicture }> = ({ s }) => (
  <div className="flex flex-wrap gap-1.5" aria-label="Stock">
    <StockCell label="Asked" value={s.asked} uom={s.uom} tone="text-slate-900 dark:text-slate-100" />
    <StockCell label="On hand" value={s.onhand} uom={s.uom} title={`Allocated ${s.allocated}`} />
    <StockCell label="Available" value={s.available} uom={s.uom} tone={s.covers ? 'text-emerald-700 dark:text-emerald-400' : s.available > 0 ? 'text-slate-900 dark:text-slate-100' : 'text-slate-500 dark:text-slate-400'} />
    <StockCell label="WH2" value={s.wh2} uom={s.uom} tone={s.wh2 > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'} title="Transferable from WH2" />
    <StockCell label="Wait repair" value={s.waitRepair} uom={s.uom} tone={s.waitRepair > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'} />
    <StockCell label="On order" value={s.onOrder} uom={s.uom} tone={s.onOrder > 0 ? 'text-sky-600' : 'text-slate-500 dark:text-slate-400'} title={`On a PO, not received yet${s.poStandby ? ` · PO waiting ${s.poStandby}` : ''}${s.requestedInEms ? ` · requested in EMS ${s.requestedInEms}` : ''}`} />
    <StockCell label="Other requests" value={s.otherOpenQty} uom={s.uom} tone={s.otherOpenQty > 0 ? 'text-sky-600' : 'text-slate-500 dark:text-slate-400'} title={s.otherOpen.map((o) => `${o.code} ${o.quantity} (${o.status})`).join(' · ') || 'None'} />
  </div>
);

/** Part card shown when an agenda item is opened: picture, master data, interlocks, stock detail and other requests. */
export const ItemCard: React.FC<{ g: AgendaGroup; item: NexacroItemInfo | null; stock: StockPicture | null; onPreview: (i: NexacroItemInfo) => void }> = ({ g, item, stock, onPreview }) => {
  if (!item) return <p className={muted}>{g.itemCode ?? g.key} is not in the catalog: no picture or stock data.</p>;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[auto_1fr_1fr] gap-4 text-xs">
      <div className="space-y-1">
        <ComponentThumbnail item={item} onPreview={onPreview} />
        <button type="button" onClick={() => onPreview(item)} className="text-[11px] text-blue-600 hover:underline">
          Larger picture
        </button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <dt className="text-slate-500 dark:text-slate-400">Description</dt>
        <dd>{item.description}</dd>
        <dt className="text-slate-500 dark:text-slate-400">Maker · model</dt>
        <dd>{item.maker} · {item.model}</dd>
        <dt className="text-slate-500 dark:text-slate-400">Group · vendor</dt>
        <dd>{item.catalog_group} · {item.vendor_name}</dd>
        <dt className="text-slate-500 dark:text-slate-400">Price (SP / SPR)</dt>
        <dd className="font-mono">${item.unit_price_sp.toFixed(2)} / ${item.unit_price_spr.toFixed(2)} · MOQ {item.min_order_qty || 1}</dd>
        {item.stock_department && (
          <>
            <dt className="text-slate-500 dark:text-slate-400">Stock department</dt>
            <dd>{item.stock_department}</dd>
          </>
        )}
        <dt className="text-slate-500 dark:text-slate-400">Interlocks</dt>
        <dd>
          <InterlockBadges item={item} max={6} />
          {item.hold_reason && <div className="text-amber-700 dark:text-amber-300">{item.hold_reason}</div>}
        </dd>
        {item.fdm_url && (
          <>
            <dt className="text-slate-500 dark:text-slate-400">Drawing</dt>
            <dd>
              <a href={item.fdm_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:underline">
                <ExternalLink className="w-3 h-3" /> CAD drawing (Windchill)
              </a>
            </dd>
          </>
        )}
      </dl>
      {stock && (
        <div className="space-y-2">
          <div className="font-bold text-slate-700 dark:text-slate-200">Stock and incoming</div>
          <table className="w-full">
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {[
                ['On hand', stock.onhand],
                ['  allocated', stock.allocated],
                ['  available', stock.available],
                ['WH2 transferable', stock.wh2],
                ['Waiting for repair', stock.waitRepair],
                ['On PO, not received', stock.onOrder],
                ['PO waiting', stock.poStandby],
                ['Requested in EMS', stock.requestedInEms],
              ].map(([k, v]) => (
                <tr key={k as string}>
                  <td className="py-0.5 text-slate-500 whitespace-pre dark:text-slate-400">{k}</td>
                  <td className="py-0.5 text-right font-mono">{v} {stock.uom}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div>
            <div className="font-bold text-slate-700 dark:text-slate-200">Other open requests for this code</div>
            {stock.otherOpen.length ? (
              <ul className="font-mono text-[11px]">
                {stock.otherOpen.map((o) => (
                  <li key={o.code}>
                    {o.code} · {o.quantity} {stock.uom} · {o.status} · <span className="font-sans">{o.requestor}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={muted}>None</p>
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
