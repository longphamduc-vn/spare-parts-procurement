import React, { useRef, useState } from 'react';
import { Crop, Loader2, RotateCcw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { DrawingImage } from '../../services/itemsApi';
import { apiUrl } from '../../services/procurementApi';
import { Modal } from '../common/Modal';
import { buttonClass } from '../common/Drawer';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MIN_CROP_PX = 20;

/**
 * Client-side rectangular crop tool: drag directly on the image, then save the selected area
 * as a new PNG upload through `onSave`.
 */
export const DrawingCropModal: React.FC<{
  image: DrawingImage;
  onSave: (file: File) => Promise<void>;
  onClose: () => void;
}> = ({ image, onSave, onClose }) => {
  const { t } = useLanguage();
  const imgRef = useRef<HTMLImageElement>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clampPoint = (clientX: number, clientY: number) => {
    const el = imgRef.current;
    if (!el) return { x: 0, y: 0 };
    const box = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(box.width, clientX - box.left)),
      y: Math.max(0, Math.min(box.height, clientY - box.top)),
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!imgRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = clampPoint(e.clientX, e.clientY);
    startRef.current = p;
    setRect({ x: p.x, y: p.y, w: 0, h: 0 });
    setError(null);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startRef.current) return;
    const p = clampPoint(e.clientX, e.clientY);
    const s = startRef.current;
    setRect({
      x: Math.min(s.x, p.x),
      y: Math.min(s.y, p.y),
      w: Math.abs(p.x - s.x),
      h: Math.abs(p.y - s.y),
    });
  };

  const onPointerUp = () => {
    startRef.current = null;
  };

  const save = async () => {
    const img = imgRef.current;
    if (!img || !rect || rect.w < MIN_CROP_PX || rect.h < MIN_CROP_PX) {
      setError(t('drawings.cropTooSmall'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const box = img.getBoundingClientRect();
      const scaleX = img.naturalWidth / box.width;
      const scaleY = img.naturalHeight / box.height;
      const sx = Math.round(rect.x * scaleX);
      const sy = Math.round(rect.y * scaleY);
      const sw = Math.max(1, Math.round(rect.w * scaleX));
      const sh = Math.max(1, Math.round(rect.h * scaleY));

      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode PNG'))), 'image/png');
      });
      const file = new File([blob], `${image.drawing_no}_crop.png`, { type: 'image/png' });
      await onSave(file);
      onClose();
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      setError(t('drawings.cropFailed', { reason }));
    } finally {
      setBusy(false);
    }
  };

  const valid = Boolean(rect && rect.w >= MIN_CROP_PX && rect.h >= MIN_CROP_PX);

  return (
    <Modal
      onClose={onClose}
      width="max-w-4xl"
      zClass="z-[75]"
      closeOnBackdrop={false}
      icon={<Crop className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
      title={t('drawings.cropTitle')}
      subtitle={t('drawings.cropHint')}
      footer={
        <>
          {rect && (
            <button type="button" onClick={() => setRect(null)} disabled={busy} className={`${buttonClass.ghost} mr-auto`}>
              <RotateCcw className="w-3.5 h-3.5" /> {t('drawings.cropReset')}
            </button>
          )}
          <button type="button" onClick={onClose} disabled={busy} className={buttonClass.secondary}>
            {t('common.cancel')}
          </button>
          <button type="button" onClick={() => void save()} disabled={!valid || busy} className={buttonClass.primary}>
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Crop className="w-3.5 h-3.5" />}
            {t('drawings.cropSave')}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex justify-center rounded-xl bg-slate-100 dark:bg-slate-950 p-2 select-none">
          <div
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            className="relative inline-block cursor-crosshair overflow-hidden bg-white dark:bg-white touch-none"
          >
            <img
              ref={imgRef}
              src={apiUrl(image.url)}
              alt={t('qcode.drawing.crop', { no: image.drawing_no })}
              crossOrigin="anonymous"
              draggable={false}
              className="block max-h-[60vh] max-w-full object-contain pointer-events-none"
            />
            {rect && rect.w > 0 && rect.h > 0 && (
              <div
                style={{
                  left: rect.x,
                  top: rect.y,
                  width: rect.w,
                  height: rect.h,
                  boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.45)',
                }}
                className="pointer-events-none absolute border-2 border-blue-600"
              />
            )}
          </div>
        </div>
        {error && (
          <p role="alert" className="rounded-lg bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
};
