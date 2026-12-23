import React, { useRef, useState } from 'react';
import { Columns2, ImageDown, ImageOff, Loader2, Maximize2, Square } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import { itemsApi, type DrawingImage } from '../../services/itemsApi';
import { apiUrl } from '../../services/procurementApi';
import { hasPrice, type VerdictResult } from '../../utils/qcodeVerdict';
import { buttonClass } from '../common/Drawer';
import { MAX_COMPARE, useDrawingCompare } from './drawingCompare';
import { shortName } from './ImagePreviewModal';
import { VerdictBadge } from './VerdictBadge';

const BATCH_CONCURRENCY = 3;

/** Full-size path of a stored drawing from its thumbnail path. */
export function fullUrlOf(thumbUrl: string): string {
  return thumbUrl.replace(/\?size=thumb$/, '');
}

/** The SHA-256 a drawing path names. */
function shaOf(url: string): string {
  return /([0-9a-f]{64})\.webp/.exec(url)?.[1] ?? url;
}

interface Props {
  items: NexacroItemInfo[];
  /** Q-code -> thumbnail path of its first kept drawing (codes without one are missing). */
  thumbs: Record<string, string>;
  customNames: Record<string, string>;
  selected: Set<string>;
  onToggleSelect: (code: string) => void;
  verdictFor: (item: NexacroItemInfo) => VerdictResult;
  /** Open the Q-code's detail. */
  onOpen: (item: NexacroItemInfo) => void;
  /** Open the drawing viewer of the Q-code. */
  onPreview: (item: NexacroItemInfo) => void;
  /** A drawing was read from FDM for a code that had none kept. */
  onThumb: (code: string, thumbUrl: string) => void;
  token: string | null;
}

/** The Q-code list as large pictures: one card per code with its drawing and what matters to buy it. */
export const QCodeImageGrid: React.FC<Props> = (props) => {
  const { t } = useLanguage();
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(null);
  const cancelRef = useRef(false);
  const missingCodes = props.token
    ? props.items.map((i) => i.item_code).filter((c) => !props.thumbs[c])
    : [];

  const loadMissing = async () => {
    if (!props.token || missingCodes.length === 0) return;
    cancelRef.current = false;
    const queue = [...missingCodes];
    let done = 0;
    const total = queue.length;
    setBatch({ done: 0, total });
    const worker = async () => {
      while (queue.length > 0 && !cancelRef.current) {
        const code = queue.shift()!;
        try {
          const first = (await itemsApi.drawings(props.token!, code)).images.find((i) => !i.hidden);
          if (first) props.onThumb(code, first.thumb_url);
        } catch {
          // Skip individual FDM errors so the remaining batch continues.
        } finally {
          done += 1;
          setBatch({ done, total });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(BATCH_CONCURRENCY, total) }, () => worker()));
    setBatch(null);
  };

  if (props.items.length === 0) {
    return <p className="py-14 text-center text-xs text-slate-500 dark:text-slate-400">{t('qcode.grid.empty', 'No Q-code matches the search and filters.')}</p>;
  }
  return (
    <div className="space-y-2 p-3">
      {props.token && (missingCodes.length > 0 || batch) && (
        <div className="flex items-center justify-end gap-2 text-xs">
          {batch ? (
            <>
              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t('qcode.grid.loadingProgress', { done: batch.done, total: batch.total })}
              </span>
              <button
                type="button"
                onClick={() => {
                  cancelRef.current = true;
                }}
                className={buttonClass.secondary}
              >
                <Square className="h-3 w-3" /> {t('qcode.grid.stopLoading')}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => void loadMissing()} className={buttonClass.secondary}>
              <ImageDown className="h-3.5 w-3.5" />
              {t('qcode.grid.loadMissing', { n: missingCodes.length })}
            </button>
          )}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {props.items.map((item) => <Card key={item.item_code} item={item} {...props} />)}
      </div>
    </div>
  );
};

const Card: React.FC<Props & { item: NexacroItemInfo }> = ({
  item, thumbs, customNames, selected, onToggleSelect, verdictFor, onOpen, onPreview, onThumb, token,
}) => {
  const { t, language } = useLanguage();
  const compare = useDrawingCompare();
  const code = item.item_code;
  const thumb = thumbs[code];
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [missing, setMissing] = useState<string | null>(null);

  const image: DrawingImage | null = thumb && size
    ? { drawing_no: code, sha256: shaOf(thumb), width: size.w, height: size.h, bytes: 0, url: fullUrlOf(thumb), thumb_url: thumb }
    : null;
  const picked = Boolean(image && compare?.isPicked(code, image));
  const full = Boolean(compare && !picked && compare.picked.length >= MAX_COMPARE);

  const loadDrawing = async () => {
    if (!token) return;
    setLoading(true);
    setMissing(null);
    try {
      const first = (await itemsApi.drawings(token, code)).images.find((i) => !i.hidden);
      if (first) onThumb(code, first.thumb_url);
      else setMissing(t('drawings.none', 'No drawing on FDM for this code.'));
    } catch (err) {
      setMissing(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const validPrice = hasPrice(item.unit_price_status_code) ? (item.unit_price_po ?? item.unit_price_sp) : 0;
  return (
    <article className={`flex flex-col rounded-xl border bg-surface dark:bg-slate-900 shadow-sm overflow-hidden ${selected.has(code) ? 'border-blue-600 ring-2 ring-blue-600/20' : 'border-slate-200 dark:border-slate-800'}`}>
      <div className="group relative h-56 bg-white dark:bg-white border-b border-slate-200 dark:border-slate-800">
        {thumb ? (
          <button type="button" onClick={() => onPreview(item)} className="h-full w-full p-2" aria-label={t('qcode.showDrawingOf', { code })}>
            <img src={apiUrl(thumb)} alt={t('qcode.drawing.alt', { no: code })} loading="lazy" className="h-full w-full object-contain"
              onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
          </button>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 bg-slate-50 dark:bg-slate-800/60 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
            <ImageOff className="h-6 w-6" />
            {missing ?? t('qcode.grid.noPicture', 'No drawing kept yet.')}
            {token && !missing && (
              <button type="button" onClick={() => void loadDrawing()} disabled={loading}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-900 px-2.5 py-1 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800">
                {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {t('qcode.grid.load', 'Look up FDM')}
              </button>
            )}
            <button type="button" onClick={() => onPreview(item)} className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
              {t('qcode.grid.addPicture', 'Open to add a picture')}
            </button>
          </div>
        )}
        <label className="absolute left-2 top-2 rounded-md bg-surface/90 dark:bg-slate-900/90 p-1 shadow-sm" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={selected.has(code)} onChange={() => onToggleSelect(code)} aria-label={t('qcode.cell.select', { code })} />
        </label>
        {thumb && (
          <span className="absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            {compare && image && (
              <button type="button" onClick={() => compare.toggle(code, image)} disabled={full} aria-pressed={picked}
                title={full ? t('drawings.compareFull', 'At most {{n}} pictures are compared.', { n: String(MAX_COMPARE) }) : t('drawings.pick', 'Compare')}
                aria-label={t('drawings.pick', 'Compare')}
                className={`rounded-lg p-1.5 shadow-sm disabled:opacity-40 ${picked ? 'bg-blue-600 text-white' : 'bg-surface/90 dark:bg-slate-900/90 text-slate-700 dark:text-slate-200 hover:bg-blue-50'}`}>
                <Columns2 className="h-4 w-4" />
              </button>
            )}
            <button type="button" onClick={() => onPreview(item)} aria-label={t('qcode.showDrawingOf', { code })}
              className="rounded-lg bg-surface/90 dark:bg-slate-900/90 p-1.5 text-slate-700 dark:text-slate-200 shadow-sm hover:bg-blue-50">
              <Maximize2 className="h-4 w-4" />
            </button>
          </span>
        )}
        {picked && <span className="absolute bottom-2 left-2 rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white">{t('drawings.picked', 'In comparison')}</span>}
      </div>

      <button type="button" onClick={() => onOpen(item)} className="flex flex-1 flex-col gap-1.5 p-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-mono text-sm font-bold text-blue-600 dark:text-blue-400">{code}</div>
            <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100" title={item.description}>
              {customNames[code] || shortName(item.description)}
            </div>
            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">{[item.maker, item.model].filter(Boolean).join(' · ')}</div>
          </div>
          <VerdictBadge result={verdictFor(item)} lang={language} showReasons={false} />
        </div>
        <dl className="mt-auto grid grid-cols-3 gap-2 text-[11px]">
          <div>
            <dt className="text-slate-500 dark:text-slate-400">{t('qcode.preview.price', 'Unit price (SP)')}</dt>
            <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100">{validPrice > 0 ? `${validPrice.toFixed(2)} USD` : '—'}</dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">{t('qcode.preview.available', 'Available stock')}</dt>
            <dd className={`font-mono font-semibold ${item.available_qty > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-900 dark:text-slate-100'}`}>
              {item.available_qty} {item.uom || 'EA'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">{t('qcode.preview.leadTime', 'Lead time')}</dt>
            <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100">
              {item.lead_time_days ? t('qcode.preview.days', '{{n}} days', { n: String(item.lead_time_days) }) : '—'}
            </dd>
          </div>
        </dl>
      </button>
    </article>
  );
};
