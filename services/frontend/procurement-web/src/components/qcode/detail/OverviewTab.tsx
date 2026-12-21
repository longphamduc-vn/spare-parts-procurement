import React from 'react';
import { Edit3, ExternalLink, FileText, ShoppingCart } from 'lucide-react';
import { buttonClass } from '../../common/Drawer';
import { usePermissions } from '../../../hooks/usePermissions';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { useReplenishment } from '../../../context/ReplenishmentContext';
import type { NexacroItemInfo } from '../../../data/nexacroItems';
import type { ItemStatus } from '../../../services/itemsApi';
import { verdictFromItem, verdictFromStatus } from '../../../utils/qcodeVerdict';
import { formatSyncTime } from '../../../utils/itemSync';
import { qcodeStatusLabels, upStatusLabel } from '../../../utils/qcodeStatusLabels';
import { ComponentThumbnail } from '../ItemThumbnail';
import { StopPoBlock } from '../StopPoBlock';
import { PriceBlock } from '../PriceBlock';
import { StockBlock } from '../StockBlock';
import { EmsDetailBlock } from '../EmsDetailBlock';
import { DrawingsBlock } from '../DrawingsBlock';
import { VerdictBadge } from '../VerdictBadge';
import type { Anchor } from './useDetailFocus';

const Stat: React.FC<{ label: string; children: React.ReactNode; id?: string; tabIndex?: number; className?: string }> = ({ label, children, id, tabIndex, className = '' }) => (
  <div id={id} tabIndex={tabIndex} className={`p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 outline-none ${className}`}>
    <div className="text-[10px] font-bold uppercase text-slate-500 mb-0.5 dark:text-slate-400">{label}</div>
    <div className="text-xs text-slate-800 dark:text-slate-200">{children}</div>
  </div>
);

const MiniStat: React.FC<{ label: string; className?: string; title?: string; children: React.ReactNode }> = ({ label, className = '', title, children }) => (
  <div>
    <div className="text-[10px] text-slate-500 dark:text-slate-400">{label}</div>
    <div className={`font-semibold ${className}`} title={title}>
      {children}
    </div>
  </div>
);

/** 5. Purchasing figures read from EMS. */
const BuySection: React.FC<{ item: NexacroItemInfo; status: ItemStatus }> = ({ item, status }) => {
  const { t } = useLanguage();
  return (
    <div id="section-buy" className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-2">
      <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">{t('qcodeBlocks.purchasing')}</div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
        <MiniStat label={`MOQ${item.mpq ? ' / MPQ' : ''}`} className="tabular-nums">
          {status.min_order_qty ?? item.min_order_qty ?? '—'}
          {item.mpq ? ` / ${item.mpq}` : ''}
        </MiniStat>
        <MiniStat label={t('qcodeBlocks.leadTimeDays')} className="tabular-nums">
          {status.lead_time_days ?? '—'}
        </MiniStat>
        <MiniStat label="UOM">{status.uom || item.uom || '—'}</MiniStat>
        <MiniStat label={t('qcodeBlocks.buyType')}>{status.buy_item_type || '—'}</MiniStat>
        <MiniStat label="Req / Stby / Rem" className="tabular-nums">
          {status.detail_checked_at ? `${status.request_qty ?? 0} / ${status.po_standby_qty ?? 0} / ${status.po_remained_qty ?? 0}` : '—'}
        </MiniStat>
        <MiniStat label="Vendor" className="truncate" title={status.vendor_name || ''}>
          {status.vendor_name || '—'}
        </MiniStat>
      </div>
    </div>
  );
};

/** SSO mode: the EMS status record, section by section. */
const EmsOverview: React.FC<{ item: NexacroItemInfo; status: ItemStatus; anchor: Anchor; onStatusUpdated?: (status: ItemStatus) => void }> = ({
  item,
  status,
  anchor,
  onStatusUpdated,
}) => {
  const { getToken } = useAuth();
  const { language } = useLanguage();
  const labels = qcodeStatusLabels(language);
  const stepNames: Record<string, string> = {
    stock: labels.stepStock,
    interlock: labels.stepInterlock,
    price: labels.stepPrice,
    target: labels.stepTarget,
    detail: labels.stepDetail,
  };
  const stepErrors = Object.entries(status.step_errors ?? {}).filter(([, msg]) => Boolean(msg));
  return (
    <div className="space-y-3" id="section-ems-overview">
      {stepErrors.length > 0 && (
        <ul
          className="px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-300 space-y-0.5"
          role="alert"
        >
          {stepErrors.map(([step, msg]) => (
            <li key={step} title={msg}>
              <b>{stepNames[step] ?? step}:</b> {labels.reasonSTEP_ERROR}
            </li>
          ))}
        </ul>
      )}
      <StopPoBlock status={status} item={item} lang={language} onStatusUpdated={onStatusUpdated} />
      <div {...anchor('price')}>
        <PriceBlock status={status} lang={language} />
      </div>
      <div {...anchor('stock')}>
        <StockBlock status={status} teamStock={status.team_stock ?? item.team_stock} lang={language} />
      </div>
      <BuySection item={item} status={status} />
      <EmsDetailBlock code={item.item_code} status={status} token={getToken()} lang={language} onUpdated={onStatusUpdated} />
      <DrawingsBlock code={item.item_code} token={getToken()} lang={language} />
    </div>
  );
};

/** Purchase prep and open requisitions of the code, linking to their screens. */
const InAppStats: React.FC<{ code: string; anchor: Anchor }> = ({ code, anchor }) => {
  const { setActiveView } = useProcurement();
  const { cartCountByCode, openReqsByCode } = useReplenishment();
  const can = usePermissions();
  const cartCount = cartCountByCode.get(code) ?? 0;
  const openReqs = openReqsByCode.get(code) ?? [];
  return (
    <>
      <Stat label="Purchase prep" {...anchor('cart')}>
        {cartCount && can.registerPurchases ? (
          <button type="button" onClick={() => setActiveView('purchase-prep')} className="text-blue-600 hover:underline inline-flex items-center gap-1 text-left">
            <ShoppingCart className="w-3 h-3 shrink-0" />
            {cartCount} line{cartCount > 1 ? 's' : ''} in purchase prep
          </button>
        ) : cartCount ? (
          <span className="inline-flex items-center gap-1">
            <ShoppingCart className="w-3 h-3 shrink-0" />
            {cartCount} line{cartCount > 1 ? 's' : ''} in purchase prep (registered by engineers)
          </span>
        ) : (
          <span className="text-slate-500 dark:text-slate-400">Not in purchase prep</span>
        )}
      </Stat>
      <Stat label="Requisition">
        {openReqs.length ? (
          <button type="button" onClick={() => setActiveView('progress')} className="text-blue-600 hover:underline inline-flex items-center gap-1 text-left">
            <FileText className="w-3 h-3 shrink-0" />
            {openReqs.length === 1
              ? `${openReqs[0].code} · ${openReqs[0].department} · ${openReqs[0].status}`
              : `${openReqs.length} open (${[...new Set(openReqs.map((r) => r.department))].length} teams)`}
          </button>
        ) : (
          <span className="text-slate-500 dark:text-slate-400">No open requisition</span>
        )}
      </Stat>
    </>
  );
};

/** Without an EMS status: the catalogue figures of the item. */
const LocalOverview: React.FC<{ item: NexacroItemInfo; anchor: Anchor }> = ({ item, anchor }) => {
  const { language } = useLanguage();
  const { leadTimeFor } = useReplenishment();
  const labels = qcodeStatusLabels(language);
  const leadTime = item.lead_time_days ?? leadTimeFor(item.item_code);
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
      <Stat label={labels.refPriceHeader} {...anchor('price')}>
        <span className="font-mono font-bold" title={labels.refPriceTooltip}>
          ${item.unit_price_sp.toFixed(2)}
        </span>{' '}
        {item.uom && `/ ${item.uom}`}
        <div className="text-[10px] text-slate-500 dark:text-slate-400">
          {item.unit_price_po != null ? `${labels.poPriceLabel} $${item.unit_price_po.toFixed(2)} · ` : ''}
          {upStatusLabel(item.unit_price_status_code, language)}
        </div>
        {(item.detail_checked_at || item.status_checked_at) && (
          <div className="text-[10px] text-slate-500 dark:text-slate-400">{formatSyncTime(item.detail_checked_at ?? item.status_checked_at ?? null)}</div>
        )}
      </Stat>
      <Stat label="Stock">
        <span className="font-mono">
          Avail <strong className={item.available_qty > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}>{item.available_qty}</strong> / Onhand {item.onhand_qty} / Alloc{' '}
          {item.allocated_qty}
        </span>
        <div className="text-[10px] text-slate-500 dark:text-slate-400">
          Transfer {item.transfer_qty} · Repair {item.wait_repair_qty}
        </div>
        <div className="text-[10px] text-amber-700 dark:text-amber-400">{labels.stockNote}</div>
      </Stat>
      <Stat label="Order limits">
        MOQ <strong>{item.from_ems_api ? item.min_order_qty || '—' : item.min_order_qty || 1}</strong> {item.uom}
        {item.mpq ? <span className="text-slate-500 dark:text-slate-400"> · MPQ {item.mpq}</span> : null}
        <div className="text-[10px] text-slate-500 dark:text-slate-400">{item.buy_item_type}</div>
      </Stat>
      <Stat label="Lead time">
        <span className="font-mono font-semibold">{leadTime !== undefined ? `${leadTime} days` : '—'}</span>
      </Stat>
      <Stat label="Vendor">{item.vendor_name || 'N/A'}</Stat>
      <Stat label="Stock department">{item.stock_department || 'N/A'}</Stat>
      <InAppStats code={item.item_code} anchor={anchor} />
    </div>
  );
};

/** Picture, names and verdict, then the EMS status sections (or the catalogue figures). */
export const OverviewTab: React.FC<{
  item: NexacroItemInfo;
  status?: ItemStatus | null;
  anchor: Anchor;
  onEditName: (item: NexacroItemInfo) => void;
  onPreviewImage: (item: NexacroItemInfo) => void;
  onStatusUpdated?: (status: ItemStatus) => void;
}> = ({ item, status, anchor, onEditName, onPreviewImage, onStatusUpdated }) => {
  const { language } = useLanguage();
  const { customNames } = useReplenishment();
  const customName = customNames[item.item_code];
  return (
    <div className="space-y-4" id="qd-tab-overview">
      <div className="flex gap-4">
        <ComponentThumbnail item={item} onPreview={onPreviewImage} />
        <div className="flex-1 min-w-0 text-xs space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-900 dark:text-slate-100">{customName || item.description}</span>
            <button type="button" onClick={() => onEditName(item)} className={buttonClass.ghost} title="Edit custom name">
              <Edit3 className="w-3.5 h-3.5" />
            </button>
          </div>
          {customName && <div className="text-slate-500 dark:text-slate-400">{item.description}</div>}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <VerdictBadge result={status ? verdictFromStatus(status) : verdictFromItem(item)} lang={language} />
            {status?.checked_at && <span className="text-[10px] text-slate-500 tabular-nums dark:text-slate-400">{formatSyncTime(status.checked_at)}</span>}
          </div>
        </div>
      </div>

      {status ? (
        <EmsOverview item={item} status={status} anchor={anchor} onStatusUpdated={onStatusUpdated} />
      ) : (
        <>
          <LocalOverview item={item} anchor={anchor} />
          <div {...anchor('stock')}>
            <StockBlock teamStock={item.team_stock} lang={language} showWhenEmpty />
          </div>
        </>
      )}

      {item.fdm_url && (
        <a href={item.fdm_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline">
          <ExternalLink className="w-3.5 h-3.5" /> Open Windchill CAD drawing
        </a>
      )}
    </div>
  );
};
