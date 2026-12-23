import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Edit3, Image as ImageIcon, Repeat, ShoppingCart } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { NexacroItemInfo } from '../../../data/nexacroItems';
import type { ItemStatus } from '../../../services/itemsApi';
import { formatPriceAge, isRecentlyChanged } from '../../../services/qcodeSource';
import { formatSyncTime } from '../../../utils/itemSync';
import { qcodeStatusLabels, upStatusLabel } from '../../../utils/qcodeStatusLabels';
import type { VerdictReason, VerdictResult } from '../../../utils/qcodeVerdict';
import { displayPrice } from '../../../utils/displayPrice';
import { copyText } from '../../../utils/clipboard';
import { VerdictBadge } from '../VerdictBadge';
import { PriceText } from '../PriceText';
import { StatusBadges, type DetailTarget } from '../ItemBadges';

/**
 * The cells of a Q-Code row, as Part lookup shows them. Every list of Q-Codes uses these, so the
 * screens cannot drift apart (frontend-ui.md: reuse components, never a lookalike).
 */

const td = 'py-2.5 px-3';

const REASON_ANCHOR: Partial<Record<VerdictReason, DetailTarget>> = {
  STOP_PO: { tab: 'interlocks', anchor: 'stop' },
  STOP_PO_UNUSED: { tab: 'interlocks', anchor: 'stop' },
  NO_PRICE: { tab: 'interlocks', anchor: 'price' },
  UP002: { tab: 'interlocks', anchor: 'price' },
  UP003: { tab: 'interlocks', anchor: 'price' },
  UP004: { tab: 'interlocks', anchor: 'price' },
  AGING: { tab: 'interlocks', anchor: 'aging' },
  TRANSFER: { tab: 'interlocks', anchor: 'wh2' },
  WAIT_REPAIR: { tab: 'interlocks', anchor: 'repair' },
  PO_OPT_TARGET: { tab: 'interlocks', anchor: 'poopt' },
  QUALITY_MGT_TARGET: { tab: 'interlocks', anchor: 'qlty' },
  DISUSE: { tab: 'interlocks', anchor: 'disuse' },
};

/** Where the detail drawer opens for a clicked verdict reason. */
export const reasonTarget = (reason?: VerdictReason): DetailTarget => (reason && REASON_ANCHOR[reason]) || { tab: 'overview' };
const stop = (e: React.MouseEvent) => e.stopPropagation();

export const SelectCell: React.FC<{ code: string; selected: boolean; onToggle: () => void }> = ({ code, selected, onToggle }) => {
  const { t } = useLanguage();
  return (
    <td className={td} onClick={stop}>
      <input type="checkbox" checked={selected} onChange={onToggle} aria-label={t('qcode.cell.select', { code })} />
    </td>
  );
};

/** Q-Code with copy and drawing buttons, the model below; `children` adds lines under it. */
export const CodeCell: React.FC<{
  item: NexacroItemInfo;
  /** Show the drawing button (a drawing is known for the code). */
  hasDrawing: boolean;
  /** Stored local thumbnail URL for hover preview (never triggers FDM). */
  thumbUrl?: string;
  onPreview: () => void;
  children?: React.ReactNode;
}> = ({ item, hasDrawing, thumbUrl, onPreview, children }) => {
  const { t } = useLanguage();
  const code = item.item_code;
  const [copied, setCopied] = useState(false);
  const [hoverPos, setHoverPos] = useState<{ top: number; left: number } | null>(null);
  const hoverTimerRef = useRef<number | null>(null);

  const clearHover = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoverPos(null);
  };

  useEffect(() => () => {
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
  }, []);

  const scheduleHover = (el: HTMLElement) => {
    if (!thumbUrl) return;
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    const rect = el.getBoundingClientRect();
    hoverTimerRef.current = window.setTimeout(() => {
      const top = Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 230));
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - 260));
      setHoverPos({ top, left });
      hoverTimerRef.current = null;
    }, 200);
  };

  const copy = () => {
    void copyText(code).then((ok) => {
      if (!ok) return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <td className={td}>
      <div className="flex items-center gap-1">
        <span className="font-mono font-bold text-blue-600 dark:text-blue-400">{code}</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            copy();
          }}
          className="text-slate-300 hover:text-slate-600"
          title={t('qcode.cell.copy')}
        >
          {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
        </button>
        {hasDrawing && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              clearHover();
              onPreview();
            }}
            onMouseEnter={(e) => scheduleHover(e.currentTarget)}
            onMouseLeave={clearHover}
            onBlur={clearHover}
            className="text-slate-500 hover:text-blue-600 dark:text-slate-400"
            title={t('qcode.showDrawing')}
            aria-label={t('qcode.showDrawingOf', { code })}
          >
            <ImageIcon className="w-3 h-3" />
          </button>
        )}
      </div>
      {hoverPos && thumbUrl && (
        <div
          className="fixed z-50 pointer-events-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-1.5 w-[240px]"
          style={{ top: hoverPos.top, left: hoverPos.left }}
          aria-hidden="true"
        >
          <img src={thumbUrl} alt={code} className="w-full h-[170px] object-contain rounded bg-slate-50 dark:bg-slate-800" />
          <div className="mt-1 px-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">{code}</div>
        </div>
      )}
      <div className="text-[10px] font-mono text-slate-500 truncate max-w-[140px] dark:text-slate-400" title={t('qcode.cell.model', { model: item.model })}>
        {item.model || '—'}
      </div>
      {children}
    </td>
  );
};

/** Custom name (bold) over the EMS description, with Maker · Model · Category sub-line and rename button on hover. */
export const DescriptionCell: React.FC<{ item: NexacroItemInfo; customName?: string; onEditName: () => void }> = ({ item, customName, onEditName }) => {
  const { t } = useLanguage();
  const meta = [item.maker, item.model, item.catalog_group].filter(Boolean).join(' · ');
  return (
    <td className={td}>
      <div className="flex items-start gap-1 group/name">
        <div className="min-w-0">
          {customName && (
            <div className="font-bold text-slate-900 dark:text-slate-100 line-clamp-1" title={customName}>
              {customName}
            </div>
          )}
          <div className={`line-clamp-2 ${customName ? 'text-slate-500 dark:text-slate-400' : 'text-slate-700 dark:text-slate-300'}`} title={item.description}>
            {item.description}
          </div>
          {meta && (
            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400 truncate" title={meta}>
              {meta}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onEditName();
          }}
          className="opacity-0 group-hover/name:opacity-100 focus:opacity-100 text-slate-500 hover:text-blue-600 shrink-0 dark:text-slate-400"
          title={t('qcode.editCustomName')}
          aria-label={t('qcode.editCustomNameOf', { code: item.item_code })}
        >
          <Edit3 className="w-3 h-3" />
        </button>
      </div>
    </td>
  );
};

export const VerdictCell: React.FC<{ verdict: VerdictResult; onReason: (reason?: VerdictReason) => void }> = ({ verdict, onReason }) => {
  const { language } = useLanguage();
  return (
    <td className={td}>
      <VerdictBadge result={verdict} lang={language} onClick={onReason} />
    </td>
  );
};

/** Available quantity (green when some, rose when none); the tooltip has onhand, allocation and the rest. */
export const StockCell: React.FC<{ item: NexacroItemInfo; status?: ItemStatus | null; ssoMode: boolean; onOpen: () => void }> = ({
  item,
  status,
  ssoMode,
  onOpen,
}) => {
  const { language, t } = useLanguage();
  const labels = qcodeStatusLabels(language);
  return (
    <td
      data-tour="qcode-onhand-cell"
      className={`${td} text-right tabular-nums whitespace-nowrap cursor-pointer hover:bg-blue-50/60 dark:hover:bg-blue-950/30 transition-colors`}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      title={
        ssoMode && status
          ? [
              t('qcode.cell.stock', { avail: status.available_qty ?? '—', onhand: status.onhand_qty ?? '—', alloc: status.allocated_qty ?? '—' }),
              t('qcode.cell.stockMore', { transfer: status.stock_transfer_qty ?? '—', repairReq: status.stock_repair_request_qty ?? '—', waitRepair: status.stock_wait_repair_qty ?? '—' }),
              labels.stockNote,
              status.stock_checked_at ? `@ ${formatSyncTime(status.stock_checked_at)}` : '',
            ]
              .filter(Boolean)
              .join('\n')
          : `${t('qcode.cell.stock', { avail: item.available_qty, onhand: item.onhand_qty, alloc: item.allocated_qty })}\n${labels.stockNote}`
      }
    >
      <strong className={item.available_qty > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{item.available_qty}</strong>
    </td>
  );
};

export const MoqCell: React.FC<{ item: NexacroItemInfo }> = ({ item }) => (
  <td className={`${td} text-right tabular-nums`}>
    {item.min_order_qty ? item.min_order_qty : <span className="text-slate-500 dark:text-slate-400">—</span>}
  </td>
);

/** EMS lead time; else the team's own (greyed); else a dash. */
export const LeadTimeCell: React.FC<{ item: NexacroItemInfo; teamLeadTime?: number }> = ({ item, teamLeadTime }) => {
  const { t, language } = useLanguage();
  const emsLeadTime = item.lead_time_days ?? undefined;
  return (
    <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
      {emsLeadTime !== undefined ? (
        t('qcode.leadTimeDays', { n: emsLeadTime })
      ) : teamLeadTime !== undefined ? (
        <span className="text-slate-500 dark:text-slate-400" title={qcodeStatusLabels(language).colLeadTimeTip}>
          {t('qcode.leadTimeDays', { n: teamLeadTime })}
        </span>
      ) : (
        <span className="text-slate-500 dark:text-slate-400">—</span>
      )}
    </td>
  );
};

/** The shown price (registered, reference or another site's), with the "changed lately" dot and an old-price line. */
export const PriceCell: React.FC<{ item: NexacroItemInfo; status?: ItemStatus | null; ssoMode: boolean; onHistory: () => void }> = ({
  item,
  status,
  ssoMode,
  onHistory,
}) => {
  const { language } = useLanguage();
  const labels = qcodeStatusLabels(language);
  const age = ssoMode ? formatPriceAge(status?.price_checked_at ?? item.status_checked_at, language) : null;
  return (
    <td className={`${td} text-right`}>
      <div
        className="font-mono font-bold inline-flex items-center justify-end gap-1"
        title={[
          `${labels.ref_price}: $${item.unit_price_sp.toFixed(2)}${
            status?.ref_price_repair != null ? ` · ${labels.ref_price_repair}: $${status.ref_price_repair.toFixed(2)}` : ''
          }${status?.ref_price_reuse != null ? ` · ${labels.ref_price_reuse}: $${status.ref_price_reuse.toFixed(2)}` : ''}`,
          item.unit_price_status_code ? upStatusLabel(item.unit_price_status_code, language) : '',
          status?.step_errors?.price ? `${labels.stepErrorWarn} ${formatSyncTime(status.price_checked_at ?? null)}: ${status.step_errors.price}` : '',
        ]
          .filter(Boolean)
          .join('\n')}
      >
        {ssoMode && isRecentlyChanged(item.status_changed_at) && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onHistory();
            }}
            title={labels.recentlyChanged}
            aria-label={labels.recentlyChanged}
            className="w-2.5 h-2.5 rounded-full bg-blue-500 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1"
          />
        )}
        {status?.step_errors?.price && <span className="inline-block w-2 h-2 rounded-full bg-amber-500 shrink-0" aria-label={labels.reasonSTEP_ERROR} />}
        <PriceText price={displayPrice(item, status, ssoMode)} />
      </div>
      {/* Only an old price earns a line; a fresh one says nothing. */}
      {age?.stale && <div className="text-[10px] mt-0.5 text-amber-700 dark:text-amber-400 font-semibold">{age.text}</div>}
    </td>
  );
};

/** The code in this app: open requisitions, rules, substitute group, then the rule and cart buttons; `before` adds controls in front. */
export const InAppCell: React.FC<{
  badges: React.ComponentProps<typeof StatusBadges>;
  onRule?: () => void;
  ruleTitle?: string;
  onCart?: () => void;
  cartTitle?: string;
  cartCount?: number;
  before?: React.ReactNode;
  after?: React.ReactNode;
}> = ({ badges, onRule, ruleTitle, onCart, cartTitle, cartCount = 0, before, after }) => (
  <td className={td} onClick={stop}>
    <div className="flex items-center justify-end gap-2">
      {before}
      <StatusBadges {...badges} />
      {onRule && (
        <button
          type="button"
          onClick={onRule}
          title={ruleTitle}
          className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 dark:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <Repeat className="w-4 h-4" />
        </button>
      )}
      {after}
      {onCart && (
        <button
          type="button"
          onClick={onCart}
          title={cartTitle}
          aria-label={cartTitle}
          className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 inline-flex items-center gap-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <ShoppingCart className="w-4 h-4" />
          {cartCount > 0 && <span className="text-[10px] font-bold">{cartCount}</span>}
        </button>
      )}
    </div>
  </td>
);

