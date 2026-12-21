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

const MiniStat: React.FC<{ label: string; className?: string; title?: string; children: React.ReactNode }> = ({ label, className = '', title, children }) => (
  <div className="min-w-0">
    <div className="text-[10px] text-slate-500 dark:text-slate-400">{label}</div>
    <div className={`font-semibold text-slate-800 dark:text-slate-100 ${className}`} title={title}>
      {children}
    </div>
  </div>
);

/** Fallback pricing card matching PriceBlock's exact layout when EMS status is not loaded yet. */
const LocalPriceBlock: React.FC<{ item: NexacroItemInfo }> = ({ item }) => {
  const { language, t } = useLanguage();
  const labels = qcodeStatusLabels(language);
  const synced = item.detail_checked_at ?? item.status_checked_at ?? null;
  return (
    <div id="section-price" className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">{t('qcodeBlocks.pricingTitle')}</span>
        {synced && <span className="text-[10px] text-slate-500 tabular-nums dark:text-slate-400">{formatSyncTime(synced)}</span>}
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <MiniStat label={labels.refPriceHeader} className="font-mono tabular-nums" title={labels.refPriceTooltip}>
          {item.unit_price_sp > 0 ? `$${item.unit_price_sp.toFixed(2)}` : '—'}
        </MiniStat>
        <MiniStat label={labels.poPriceLabel} className="font-mono tabular-nums">
          {item.unit_price_po != null ? `$${item.unit_price_po.toFixed(2)}` : '—'}
        </MiniStat>
      </div>
      <div className="text-[10px] text-slate-500 dark:text-slate-400">
        {upStatusLabel(item.unit_price_status_code, language)}
      </div>
    </div>
  );
};

/** Unified purchasing block shown for both EMS-synced and local catalog items. */
const PurchasingBlock: React.FC<{ item: NexacroItemInfo; status?: ItemStatus | null }> = ({ item, status }) => {
  const { t } = useLanguage();
  const { leadTimeFor } = useReplenishment();
  const moq = status?.min_order_qty ?? item.min_order_qty;
  const leadTime = status?.lead_time_days ?? item.lead_time_days ?? leadTimeFor(item.item_code);
  const vendor = status?.vendor_name || item.vendor_name || '';
  return (
    <div id="section-buy" className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-2">
      <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">{t('qcodeBlocks.purchasing')}</div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
        <MiniStat label={`MOQ${item.mpq ? ' / MPQ' : ''}`} className="font-mono tabular-nums">
          {moq != null && moq > 0 ? moq : '—'}
          {item.mpq ? ` / ${item.mpq}` : ''}
        </MiniStat>
        <MiniStat label={t('qcodeBlocks.leadTimeDays')} className="font-mono tabular-nums">
          {leadTime ?? '—'}
        </MiniStat>
        <MiniStat label={t('qcodeBlocks.uom')}>{status?.uom || item.uom || '—'}</MiniStat>
        <MiniStat label={t('qcodeBlocks.buyType')}>{status?.buy_item_type || item.buy_item_type || '—'}</MiniStat>
        <MiniStat label={t('qcodeBlocks.reqStbyRem')} className="font-mono tabular-nums">
          {status?.detail_checked_at ? `${status.request_qty ?? 0} / ${status.po_standby_qty ?? 0} / ${status.po_remained_qty ?? 0}` : '—'}
        </MiniStat>
        <MiniStat label={t('qcodeBlocks.vendor')} className="truncate" title={vendor || undefined}>
          {vendor || '—'}
        </MiniStat>
      </div>
    </div>
  );
};

/** Purchase prep and open requisitions of the code, linking to their screens. */
const InAppBlock: React.FC<{ code: string; anchor: Anchor }> = ({ code, anchor }) => {
  const { t } = useLanguage();
  const { setActiveView } = useProcurement();
  const { cartCountByCode, openReqsByCode } = useReplenishment();
  const can = usePermissions();
  const cartCount = cartCountByCode.get(code) ?? 0;
  const openReqs = openReqsByCode.get(code) ?? [];
  return (
    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-2">
      <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">{t('qcodeBlocks.inApp')}</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <div {...anchor('cart')}>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">{t('qcodeBlocks.purchasePrep')}</div>
          {cartCount && can.registerPurchases ? (
            <button type="button" onClick={() => setActiveView('purchase-prep')} className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 text-left font-semibold">
              <ShoppingCart className="w-3 h-3 shrink-0" />
              {t('qcodeBlocks.prepLines', { count: cartCount })}
            </button>
          ) : cartCount ? (
            <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200">
              <ShoppingCart className="w-3 h-3 shrink-0" />
              {t('qcodeBlocks.prepLinesByEngineers', { count: cartCount })}
            </span>
          ) : (
            <span className="text-slate-500 dark:text-slate-400">{t('qcodeBlocks.notInPurchasePrep')}</span>
          )}
        </div>
        <div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">{t('qcodeBlocks.requisition')}</div>
          {openReqs.length ? (
            <button type="button" onClick={() => setActiveView('progress')} className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-start gap-1.5 text-left font-semibold">
              <FileText className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {openReqs.length === 1
                  ? `${openReqs[0].code} · ${openReqs[0].department} · ${openReqs[0].status}`
                  : t('qcodeBlocks.openReqsCount', { count: openReqs.length, teams: new Set(openReqs.map((r) => r.department)).size })}
              </span>
            </button>
          ) : (
            <span className="text-slate-500 dark:text-slate-400">{t('qcodeBlocks.noOpenRequisition')}</span>
          )}
        </div>
      </div>
    </div>
  );
};

/** Unified Q-Code overview tab: always renders the same block layout regardless of EMS sync status. */
export const OverviewTab: React.FC<{
  item: NexacroItemInfo;
  status?: ItemStatus | null;
  anchor: Anchor;
  onEditName: (item: NexacroItemInfo) => void;
  onPreviewImage: (item: NexacroItemInfo) => void;
  onStatusUpdated?: (status: ItemStatus) => void;
}> = ({ item, status, anchor, onEditName, onPreviewImage, onStatusUpdated }) => {
  const { getToken } = useAuth();
  const { language, t } = useLanguage();
  const { customNames } = useReplenishment();
  const labels = qcodeStatusLabels(language);
  const customName = customNames[item.item_code];
  const stepNames: Record<string, string> = {
    stock: labels.stepStock,
    interlock: labels.stepInterlock,
    price: labels.stepPrice,
    target: labels.stepTarget,
    detail: labels.stepDetail,
  };
  const stepErrors = Object.entries(status?.step_errors ?? {}).filter(([, msg]) => Boolean(msg));

  return (
    <div className="space-y-3" id="qd-tab-overview">
      <div className="flex gap-4">
        <ComponentThumbnail item={item} onPreview={onPreviewImage} />
        <div className="flex-1 min-w-0 text-xs space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-900 dark:text-slate-100">{customName || item.description}</span>
            <button type="button" onClick={() => onEditName(item)} className={buttonClass.ghost} title={t('qcodeBlocks.details')}>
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

      {status && <StopPoBlock status={status} item={item} lang={language} onStatusUpdated={onStatusUpdated} />}

      <div {...anchor('price')}>
        {status ? <PriceBlock status={status} lang={language} /> : <LocalPriceBlock item={item} />}
      </div>

      <div {...anchor('stock')}>
        <StockBlock
          status={status}
          fallbackItem={status ? undefined : item}
          teamStock={status?.team_stock ?? item.team_stock}
          lang={language}
          showWhenEmpty
        />
      </div>

      <PurchasingBlock item={item} status={status} />

      <InAppBlock code={item.item_code} anchor={anchor} />

      {status && (
        <>
          <EmsDetailBlock code={item.item_code} status={status} token={getToken()} lang={language} onUpdated={onStatusUpdated} />
          <DrawingsBlock code={item.item_code} token={getToken()} lang={language} />
        </>
      )}

      {item.fdm_url && (
        <a href={item.fdm_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">
          <ExternalLink className="w-3.5 h-3.5" /> {t('qcodeBlocks.openCadDrawing')}
        </a>
      )}
    </div>
  );
};
