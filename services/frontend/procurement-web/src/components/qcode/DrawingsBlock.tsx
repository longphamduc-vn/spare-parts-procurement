import React, { useCallback } from 'react';
import { ImageOff, Loader2 } from 'lucide-react';
import { itemsApi, type DrawingImage } from '../../services/itemsApi';
import { apiUrl } from '../../services/procurementApi';
import type { UiLang } from '../../utils/qcodeStatusLabels';
import { translator } from '../../i18n/translate';
import { useLoad } from '../../hooks/useLoad';

/**
 * Drawing images of a Q-code (FDM and uploads): null while loading, or the error FDM / the API
 * answered. `setImages` applies a change made here (upload, hide, remove) without asking again.
 */
export function useDrawings(code: string, token: string | null): {
  images: DrawingImage[] | null;
  error: string | null;
  setImages: (update: (images: DrawingImage[]) => DrawingImage[]) => void;
} {
  const { data: images, error, setData } = useLoad(
    token ? () => itemsApi.drawings(token, code).then((res) => res.images) : null,
    [code, token],
  );
  const setImages = useCallback(
    (update: (images: DrawingImage[]) => DrawingImage[]) => setData((prev) => update(prev ?? [])),
    [setData],
  );
  return { images, error: error || null, setImages };
}

/** Drawing images of the Q-code from FDM: thumbnails, a click opens the full image. */
export const DrawingsBlock: React.FC<{ code: string; token: string | null; lang: UiLang }> = ({ code, token, lang }) => {
  const { images: all, error } = useDrawings(code, token);
  const images = all && all.filter((i) => !i.hidden);
  const t = translator(lang);

  return (
    <section aria-label={t('qcodeBlocks.drawingsTitle')} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-2">
      <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">{t('qcodeBlocks.drawingsTitle')}</div>
      {!images && !error && (
        <div className="text-xs text-slate-500 flex items-center gap-1.5 dark:text-slate-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t('qcodeBlocks.drawingsLoading')}
        </div>
      )}
      {error && <div className="text-xs text-rose-600 dark:text-rose-400">{error}</div>}
      {images && images.length === 0 && (
        <div className="text-xs text-slate-500 flex items-center gap-1.5 dark:text-slate-400">
          <ImageOff className="w-3.5 h-3.5" /> {t('qcodeBlocks.drawingsNone')}
        </div>
      )}
      {images && images.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {images.map((img) => (
            <a
              key={img.sha256}
              href={apiUrl(img.url)}
              target="_blank"
              rel="noreferrer"
              title={`${img.drawing_no} · ${img.width}×${img.height}`}
              className="block rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-white hover:ring-2 hover:ring-blue-400"
            >
              <img src={apiUrl(img.thumb_url)} alt={t('qcode.drawing.alt', { no: img.drawing_no })} loading="lazy" className="w-full h-24 object-contain" />
              <div className="px-1.5 py-0.5 text-[10px] font-mono text-slate-500 truncate dark:text-slate-400">{img.drawing_no}</div>
            </a>
          ))}
        </div>
      )}
    </section>
  );
};
