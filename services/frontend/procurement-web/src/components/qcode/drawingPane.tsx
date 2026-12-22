import React, { forwardRef, useRef } from 'react';
import { Maximize, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { DrawingImage } from '../../services/itemsApi';
import { apiUrl } from '../../services/procurementApi';

/** Zoom steps of a drawing; null means "fit to the frame". */
export const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3, 4];

export function nextZoom(zoom: number | null, dir: 1 | -1): number {
  const now = zoom ?? 1;
  const next = dir > 0 ? ZOOMS.find((z) => z > now + 1e-9) : [...ZOOMS].reverse().find((z) => z < now - 1e-9);
  return next ?? now;
}

/**
 * One drawing on a white sheet: fitted to the frame (zoom null), or at `zoom` with drag to pan.
 * The ref is the scrolling element (to keep several panes in step).
 */
export const ZoomPane = forwardRef<
  HTMLDivElement,
  {
    image: DrawingImage;
    zoom: number | null;
    rotation?: number;
    className?: string;
    onScroll?: () => void;
    onZoomChange?: (zoom: number | null) => void;
    imgStyle?: React.CSSProperties;
  }
>(({ image, zoom, rotation = 0, className = '', onScroll, onZoomChange, imgStyle }, ref) => {
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const alt = `Drawing ${image.drawing_no}`;
  const transformStyle: React.CSSProperties = rotation
    ? { ...imgStyle, transform: `rotate(${rotation}deg)`, transformOrigin: 'center center' }
    : (imgStyle ?? {});
  return (
    <div
      ref={ref}
      onScroll={onScroll}
      onWheel={(e) => {
        if (!onZoomChange || !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        onZoomChange(nextZoom(zoom, e.deltaY < 0 ? 1 : -1));
      }}
      onDoubleClick={() => onZoomChange?.(zoom ? null : 2)}
      className={`relative overflow-auto bg-white dark:bg-white ${zoom ? 'cursor-grab active:cursor-grabbing' : ''} ${className}`}
      onPointerDown={(e) => {
        if (!zoom) return;
        const el = e.currentTarget;
        drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
        el.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        e.currentTarget.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
        e.currentTarget.scrollTop = drag.current.top - (e.clientY - drag.current.y);
      }}
      onPointerUp={() => (drag.current = null)}
    >
      {zoom ? (
        <img src={apiUrl(image.url)} alt={alt} draggable={false} className="max-w-none select-none"
          style={{ width: image.width * zoom, ...transformStyle }} />
      ) : (
        <div className="w-full h-full flex items-center justify-center p-2">
          <img src={apiUrl(image.url)} alt={alt} draggable={false} className="max-w-full max-h-full object-contain select-none" style={transformStyle} />
        </div>
      )}
    </div>
  );
});
ZoomPane.displayName = 'ZoomPane';

export const TOOL_BUTTON =
  'p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40';

/** Zoom out, the zoom level ("Fit" or a percentage), zoom in, back to fit, and optional rotate 90°. */
export const ZoomControls: React.FC<{
  zoom: number | null;
  onZoom: (zoom: number | null) => void;
  onRotate?: () => void;
}> = ({ zoom, onZoom, onRotate }) => {
  const { t } = useLanguage();
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
      <button type="button" className={TOOL_BUTTON} onClick={() => onZoom(nextZoom(zoom, -1))} disabled={(zoom ?? 1) <= ZOOMS[0]}
        aria-label={t('drawings.zoomOut', 'Zoom out')} title={t('drawings.zoomOut', 'Zoom out')}><ZoomOut className="w-4 h-4" /></button>
      <span className="min-w-[3.5rem] px-1 text-center font-mono tabular-nums whitespace-nowrap">{zoom ? `${Math.round(zoom * 100)}%` : t('drawings.fit', 'Fit')}</span>
      <button type="button" className={TOOL_BUTTON} onClick={() => onZoom(nextZoom(zoom, 1))} disabled={(zoom ?? 1) >= ZOOMS[ZOOMS.length - 1]}
        aria-label={t('drawings.zoomIn', 'Zoom in')} title={t('drawings.zoomIn', 'Zoom in')}><ZoomIn className="w-4 h-4" /></button>
      <button type="button" className={TOOL_BUTTON} onClick={() => onZoom(null)} disabled={!zoom}
        aria-label={t('drawings.fitWindow', 'Fit to the frame')} title={t('drawings.fitWindow', 'Fit to the frame')}><Maximize className="w-4 h-4" /></button>
      {onRotate && (
        <button type="button" className={TOOL_BUTTON} onClick={onRotate}
          aria-label={t('drawings.rotate', 'Rotate 90°')} title={t('drawings.rotate', 'Rotate 90°')}><RotateCw className="w-4 h-4" /></button>
      )}
    </span>
  );
};

/** The file as base64 (without the data: prefix). */
export function readBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsDataURL(file);
  });
}
