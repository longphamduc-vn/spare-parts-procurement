import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Columns2, Layers, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { DrawingImage } from '../../services/itemsApi';
import { apiUrl } from '../../services/procurementApi';
import { buttonClass } from '../common/Drawer';
import { ZoomControls, ZoomPane } from './drawingPane';

/** At most this many pictures side by side. */
export const MAX_COMPARE = 4;

export interface ComparedImage {
  qcode: string;
  image: DrawingImage;
}

interface CompareApi {
  picked: ComparedImage[];
  isPicked: (qcode: string, image: DrawingImage) => boolean;
  /** Adds or removes; false when the list is already full. */
  toggle: (qcode: string, image: DrawingImage) => boolean;
  clear: () => void;
}

const CompareContext = createContext<CompareApi | null>(null);

/** The compare list, or null outside a `DrawingCompareProvider` (no compare there). */
export function useDrawingCompare(): CompareApi | null {
  return useContext(CompareContext);
}

const keyOf = (qcode: string, image: DrawingImage) => `${qcode}:${image.sha256}`;

/**
 * Pick pictures of one or several Q-codes (from the drawing viewer or the large-image list) and
 * compare them: a tray at the bottom of the screen, then the pictures side by side or overlaid.
 */
export const DrawingCompareProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [picked, setPicked] = useState<ComparedImage[]>([]);
  const [open, setOpen] = useState(false);

  const isPicked = useCallback(
    (qcode: string, image: DrawingImage) => picked.some((p) => keyOf(p.qcode, p.image) === keyOf(qcode, image)),
    [picked],
  );
  const toggle = useCallback(
    (qcode: string, image: DrawingImage) => {
      const key = keyOf(qcode, image);
      if (picked.some((p) => keyOf(p.qcode, p.image) === key)) {
        setPicked(picked.filter((p) => keyOf(p.qcode, p.image) !== key));
        return true;
      }
      if (picked.length >= MAX_COMPARE) return false;
      setPicked([...picked, { qcode, image }]);
      return true;
    },
    [picked],
  );
  const clear = useCallback(() => setPicked([]), []);
  const api = useMemo(() => ({ picked, isPicked, toggle, clear }), [picked, isPicked, toggle, clear]);

  return (
    <CompareContext.Provider value={api}>
      {children}
      {picked.length > 0 && !open && <CompareTray onOpen={() => setOpen(true)} />}
      {open && picked.length > 0 && <CompareModal onClose={() => setOpen(false)} />}
    </CompareContext.Provider>
  );
};

const CompareTray: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const { t } = useLanguage();
  const api = useDrawingCompare();
  if (!api) return null;
  return (
    <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[70] flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-surface dark:bg-slate-900 px-3 py-2 shadow-2xl"
      role="region" aria-label={t('compare.tray', 'Pictures to compare')}>
      <ul className="flex gap-1.5">
        {api.picked.map((p) => (
          <li key={keyOf(p.qcode, p.image)} className="relative">
            <img src={apiUrl(p.image.thumb_url)} alt={`${p.qcode} ${p.image.drawing_no}`}
              className="h-11 w-14 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-white object-contain" />
            <span className="absolute inset-x-0 bottom-0 truncate rounded-b-lg bg-slate-900/70 px-1 text-[10px] font-mono text-white">{p.qcode}</span>
            <button type="button" onClick={() => api.toggle(p.qcode, p.image)}
              aria-label={t('compare.remove', 'Remove {{name}} from the comparison', { name: `${p.qcode} ${p.image.drawing_no}` })}
              className="absolute -right-1.5 -top-1.5 rounded-full bg-slate-700 p-0.5 text-white hover:bg-rose-600">
              <X className="h-3 w-3" />
            </button>
          </li>
        ))}
      </ul>
      <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
        {t('compare.count', '{{n}} / {{max}} pictures', { n: String(api.picked.length), max: String(MAX_COMPARE) })}
      </span>
      <button type="button" onClick={api.clear} className={buttonClass.secondary}>{t('compare.clear', 'Clear')}</button>
      <button type="button" onClick={onOpen} disabled={api.picked.length < 2}
        title={api.picked.length < 2 ? t('compare.pickTwo', 'Pick at least two pictures.') : undefined}
        className={buttonClass.primary}>
        <Columns2 className="h-3.5 w-3.5" /> {t('compare.open', 'Compare ({{n}})', { n: String(api.picked.length) })}
      </button>
    </div>
  );
};

type Mode = 'side' | 'overlay';

const CompareModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useLanguage();
  const api = useDrawingCompare();
  const [zoom, setZoom] = useState<number | null>(null);
  const [linked, setLinked] = useState(true);
  const [mode, setMode] = useState<Mode>('side');
  const [blend, setBlend] = useState(50);
  const panes = useRef<(HTMLDivElement | null)[]>([]);
  const syncing = useRef(false);

  useEffect(() => {
    // Capture phase: Escape closes the comparison only, not the preview under it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  if (!api) return null;
  const picked = api.picked;
  const overlay = mode === 'overlay' && picked.length === 2;

  // Panning one pane moves the others to the same place (as a share of what can be scrolled).
  const follow = (from: number) => {
    if (!linked || syncing.current) return;
    const src = panes.current[from];
    if (!src) return;
    const fx = src.scrollWidth > src.clientWidth ? src.scrollLeft / (src.scrollWidth - src.clientWidth) : 0;
    const fy = src.scrollHeight > src.clientHeight ? src.scrollTop / (src.scrollHeight - src.clientHeight) : 0;
    syncing.current = true;
    panes.current.forEach((el, i) => {
      if (!el || i === from) return;
      el.scrollLeft = fx * (el.scrollWidth - el.clientWidth);
      el.scrollTop = fy * (el.scrollHeight - el.clientHeight);
    });
    requestAnimationFrame(() => (syncing.current = false));
  };

  const cols = picked.length === 2 ? 'grid-cols-2' : picked.length === 3 ? 'grid-cols-3' : 'grid-cols-2';
  const label = (p: ComparedImage) => (
    <span className="truncate">
      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{p.qcode}</span>{' '}
      <span className="font-mono text-slate-500 dark:text-slate-400">{p.image.drawing_no}</span>
      {p.image.source === 'upload' && (
        <span className="ml-1.5 rounded-full bg-violet-50 dark:bg-violet-950/70 px-1.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
          {t('drawings.uploaded', 'Uploaded')}
        </span>
      )}
    </span>
  );

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-slate-900/60 backdrop-blur-sm p-3 animate-fadeIn" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={t('compare.title', 'Compare pictures')}
        className="flex flex-1 min-h-0 flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}>
        <header className="flex flex-wrap items-center gap-3 border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {t('compare.title', 'Compare pictures')} ({picked.length})
          </h3>
          <ZoomControls zoom={zoom} onZoom={setZoom} />
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
            <input type="checkbox" checked={linked} onChange={(e) => setLinked(e.target.checked)} />
            {t('compare.linked', 'Move together')}
          </label>
          {picked.length === 2 && (
            <span className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5" role="group" aria-label={t('compare.mode', 'Layout')}>
              {([['side', Columns2, t('compare.side', 'Side by side')], ['overlay', Layers, t('compare.overlay', 'Overlay')]] as const).map(([id, Icon, text]) => (
                <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold ${mode === id ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
                  <Icon className="h-3.5 w-3.5" /> {text}
                </button>
              ))}
            </span>
          )}
          {overlay && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <span className="font-mono">{picked[0].qcode}</span>
              <input type="range" min={0} max={100} value={blend} onChange={(e) => setBlend(Number(e.target.value))}
                aria-label={t('compare.blend', 'Blend of the two pictures')} />
              <span className="font-mono">{picked[1].qcode}</span>
            </label>
          )}
          <button type="button" onClick={onClose} className={`${buttonClass.ghost} ml-auto`} aria-label={t('common.close', 'Close')}>
            <X className="h-5 w-5" />
          </button>
        </header>

        {overlay ? (
          <div className="relative flex-1 min-h-0 p-3">
            <div className="relative h-full rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
              <ZoomPane ref={(el) => (panes.current[0] = el)} image={picked[0].image} zoom={zoom} className="absolute inset-0" onScroll={() => follow(0)} />
              <ZoomPane ref={(el) => (panes.current[1] = el)} image={picked[1].image} zoom={zoom}
                className="absolute inset-0 !bg-transparent dark:!bg-transparent mix-blend-multiply" onScroll={() => follow(1)}
                imgStyle={{ opacity: blend / 100 }} />
            </div>
          </div>
        ) : (
          <div className={`grid flex-1 min-h-0 gap-3 p-3 ${cols}`}>
            {picked.map((p, i) => (
              <section key={keyOf(p.qcode, p.image)} className="flex min-h-0 flex-col rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs">
                  {label(p)}
                  <button type="button" onClick={() => api.toggle(p.qcode, p.image)} className={`${buttonClass.ghost} ml-auto`}
                    aria-label={t('compare.remove', 'Remove {{name}} from the comparison', { name: `${p.qcode} ${p.image.drawing_no}` })}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <ZoomPane ref={(el) => (panes.current[i] = el)} image={p.image} zoom={zoom} className="flex-1 min-h-0" onScroll={() => follow(i)} />
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
