import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Columns2, Crop, Download, Expand, Eye, EyeOff, ImageOff, ImagePlus, Loader2, Minimize2, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { usePermissions } from '../../hooks/usePermissions';
import { itemsApi, type DrawingImage } from '../../services/itemsApi';
import { ApiError, apiUrl } from '../../services/procurementApi';
import { useConfirm } from '../common/Confirm';
import { useDrawings } from './DrawingsBlock';
import { DrawingCropModal } from './DrawingCropModal';
import { MAX_COMPARE, useDrawingCompare } from './drawingCompare';
import { TOOL_BUTTON, ZoomControls, ZoomPane, readBase64 } from './drawingPane';

/** Files a user may add: pictures and PDF (page 1 is kept). */
const ACCEPT = 'image/*,application/pdf';
const MAX_UPLOAD_MB = 15;

type Translate = ReturnType<typeof useLanguage>['t'];

function uploadError(t: Translate, err: unknown): string {
  const code = err instanceof ApiError ? err.code : '';
  const known: Record<string, string> = {
    UPLOAD_TOO_LARGE: `The file is larger than ${MAX_UPLOAD_MB} MB.`,
    UPLOAD_NOT_IMAGE: 'The file is not a picture (JPG, PNG, WebP, GIF, BMP, TIFF or PDF).',
    UPLOAD_EMPTY: 'The file is empty.',
    PERMISSION_DENIED: 'Your role may not do this.',
  };
  if (known[code]) return t(`drawings.errors.${code}`, known[code], { mb: String(MAX_UPLOAD_MB) });
  return t('drawings.errors.other', 'The change was not saved: {{reason}}', {
    reason: err instanceof Error ? err.message : String(err),
  });
}

/**
 * Drawings of a Q-code, one large on a white sheet: zoom, drag to pan, previous / next (also the
 * arrow keys), download and thumbnails. Users add their own pictures (button, drop or paste);
 * ADMIN / LEC hide FDM images (an upload then replaces them). Inside a compare provider, each
 * picture can be picked for the comparison.
 */
export const DrawingViewer: React.FC<{ code: string; token: string | null }> = ({ code, token }) => {
  const { t } = useLanguage();
  const { session } = useAuth();
  const perms = usePermissions();
  const confirm = useConfirm();
  const compare = useDrawingCompare();
  const { images, error, setImages } = useDrawings(code, token);
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null);
  const [rotation, setRotation] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [cropping, setCropping] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const visible = (images ?? []).filter((i) => showHidden || !i.hidden);
  const hiddenCount = (images ?? []).filter((i) => i.hidden).length;
  const count = visible.length;
  const cur = count ? visible[Math.min(index, count - 1)] : null;
  const me = session?.user.employee_number.toLowerCase() ?? '';
  const canUpload = Boolean(token) && perms.uploadDrawings;

  useEffect(() => setIndex(0), [code]);
  useEffect(() => {
    setZoom(null);
    setRotation(0);
  }, [code, index]);

  const go = useCallback((step: number) => count > 1 && setIndex((i) => (i + step + count) % count), [count]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape' && fullscreen && !cropping) {
        e.stopPropagation();
        setFullscreen(false);
        return;
      }
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [go, fullscreen, cropping]);

  const upload = useCallback(
    async (files: File[]) => {
      if (!token || files.length === 0) return;
      setBusy(true);
      setActionError(null);
      try {
        const added: DrawingImage[] = [];
        for (const file of files) {
          const img = await itemsApi.uploadDrawing(token, code, {
            fileName: file.name || 'pasted.png',
            contentType: file.type,
            dataBase64: await readBase64(file),
          });
          added.push(img);
        }
        setImages((list) => [...added, ...list.filter((i) => !added.some((a) => a.id === i.id))]);
        setIndex(0);
      } catch (err) {
        setActionError(uploadError(t, err));
      } finally {
        setBusy(false);
      }
    },
    [token, code, setImages, t],
  );

  // A picture pasted (Ctrl+V) while the viewer is open is added to the Q-code.
  useEffect(() => {
    if (!canUpload) return undefined;
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (files.length) {
        e.preventDefault();
        void upload(files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [canUpload, upload]);

  const change = async (action: () => Promise<void>) => {
    setBusy(true);
    setActionError(null);
    try {
      await action();
    } catch (err) {
      setActionError(uploadError(t, err));
    } finally {
      setBusy(false);
    }
  };

  const setHidden = (img: DrawingImage, hidden: boolean) =>
    change(async () => {
      if (!token || img.id === undefined) return;
      const saved = await itemsApi.setDrawingHidden(token, code, img.id, hidden);
      setImages((list) => list.map((i) => (i.id === saved.id ? saved : i)));
    });

  const moveImage = (fromIdx: number, delta: -1 | 1) =>
    change(async () => {
      if (!token || !images) return;
      const toIdx = fromIdx + delta;
      if (toIdx < 0 || toIdx >= visible.length) return;
      const fromItem = visible[fromIdx];
      const toItem = visible[toIdx];
      if (fromItem.id === undefined || toItem.id === undefined) return;
      const fullOrder = images.map((i) => i.id).filter((id): id is number => id !== undefined);
      const a = fullOrder.indexOf(fromItem.id);
      const b = fullOrder.indexOf(toItem.id);
      if (a < 0 || b < 0) return;
      const nextIds = [...fullOrder];
      [nextIds[a], nextIds[b]] = [nextIds[b], nextIds[a]];
      const res = await itemsApi.reorderDrawings(token, code, nextIds);
      setImages(() => res.images);
      setIndex(toIdx);
    });

  const remove = async (img: DrawingImage) => {
    const ok = await confirm({
      title: t('drawings.removeTitle', 'Remove this picture?'),
      message: t('drawings.removeMessage', '{{name}} is removed from {{code}} for everyone.', { name: img.drawing_no, code }),
      confirmLabel: t('drawings.remove', 'Remove'),
      danger: true,
    });
    if (!ok) return;
    await change(async () => {
      if (!token || img.id === undefined) return;
      await itemsApi.removeDrawing(token, code, img.id);
      setImages((list) => list.filter((i) => i.id !== img.id));
    });
  };

  const box = 'w-full h-[26rem] rounded-xl border flex flex-col items-center justify-center gap-2 text-xs';
  const addButton = canUpload && (
    <>
      <input ref={fileInput} type="file" accept={ACCEPT} multiple hidden
        onChange={(e) => {
          void upload([...(e.target.files ?? [])]);
          e.target.value = '';
        }} />
      <button type="button" onClick={() => fileInput.current?.click()} disabled={busy}
        title={t('drawings.dropHint', 'Drop a picture here, paste it (Ctrl+V) or add a file.')}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap">
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
        {t('drawings.add', 'Add picture')}
      </button>
    </>
  );
  const dropProps = canUpload
    ? {
        onDragOver: (e: React.DragEvent) => {
          if ([...e.dataTransfer.types].includes('Files')) {
            e.preventDefault();
            setDragging(true);
          }
        },
        onDragLeave: () => setDragging(false),
        onDrop: (e: React.DragEvent) => {
          e.preventDefault();
          setDragging(false);
          void upload([...e.dataTransfer.files]);
        },
      }
    : {};
  const errorLine = actionError && (
    <p role="alert" className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/60 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
      {actionError}
    </p>
  );

  if (!token) {
    return <div className={`${box} border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400`}><ImageOff className="w-4 h-4" /> {t('drawings.signIn', 'Sign in to see the FDM drawings.')}</div>;
  }
  if (error && !images) {
    return <div className={`${box} border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 text-center text-rose-700 dark:text-rose-300`}>{error}</div>;
  }
  if (!images) {
    return <div className={`${box} border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400`}><Loader2 className="w-4 h-4 animate-spin" /> {t('drawings.loading', 'Looking up FDM…')}</div>;
  }
  if (!cur) {
    return (
      <div className="space-y-2">
        <div {...dropProps} className={`${box} ${dragging ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40' : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60'} text-slate-500 dark:text-slate-400`}>
          <ImageOff className="w-5 h-5" />
          <span>{hiddenCount ? t('drawings.allHidden', 'Every drawing of this code is hidden.') : t('drawings.none', 'No drawing on FDM for this code.')}</span>
          {canUpload && <span>{t('drawings.dropHint', 'Drop a picture here, paste it (Ctrl+V) or add a file.')}</span>}
          <span className="flex gap-2">
            {addButton}
            {hiddenCount > 0 && perms.manageDrawings && (
              <button type="button" onClick={() => setShowHidden(true)} className={TOOL_BUTTON}>
                {t('drawings.showHidden', 'Show hidden ({{n}})', { n: String(hiddenCount) })}
              </button>
            )}
          </span>
        </div>
        {errorLine}
      </div>
    );
  }

  const mine = cur.source === 'upload' && cur.uploaded_by?.toLowerCase() === me;
  const canRemove = cur.source === 'upload' && (mine || perms.manageDrawings);
  const picked = compare?.isPicked(code, cur) ?? false;
  const compareFull = Boolean(compare && !picked && compare.picked.length >= MAX_COMPARE);

  return (
    <div className="space-y-2" aria-label={t('drawings.title', 'Drawings')}>
      <div {...dropProps} className={`relative rounded-xl border ${dragging ? 'border-blue-600 ring-2 ring-blue-600/30' : 'border-slate-200 dark:border-slate-700'} overflow-hidden`}>
        <ZoomPane image={cur} zoom={zoom} rotation={rotation} onZoomChange={setZoom} className={`w-full h-[55vh] min-h-[26rem] max-h-[36rem] ${cur.hidden ? 'opacity-40' : ''}`} />
        <span className="absolute left-2 top-2 flex gap-1">
          {cur.source === 'upload' ? (
            <span className="rounded-full bg-violet-600 px-2 py-0.5 text-[11px] font-semibold text-white"
              title={t('drawings.uploadedBy', 'Added by {{who}} on {{at}}', { who: cur.uploaded_by ?? '', at: (cur.created_at ?? '').slice(0, 10) })}>
              {t('drawings.uploaded', 'Uploaded')} · {cur.uploaded_by}
            </span>
          ) : (
            <span className="rounded-full bg-slate-700 px-2 py-0.5 text-[11px] font-semibold text-white">FDM</span>
          )}
          {cur.hidden && <span className="rounded-full bg-amber-600 px-2 py-0.5 text-[11px] font-semibold text-white">{t('drawings.hidden', 'Hidden')}</span>}
        </span>
        {dragging && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-blue-600/10 text-sm font-bold text-blue-700">
            {t('drawings.dropHere', 'Drop to add the picture')}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
        <ZoomControls zoom={zoom} onZoom={setZoom} onRotate={() => setRotation((r) => (r + 90) % 360)} />
        <button
          type="button"
          className={TOOL_BUTTON}
          onClick={() => setFullscreen(true)}
          aria-label={t('drawings.fullscreen', 'Fullscreen')}
          title={t('drawings.fullscreen', 'Fullscreen')}
        >
          <Expand className="w-4 h-4" />
        </button>
        <span className="mx-1.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />
        <button type="button" className={TOOL_BUTTON} onClick={() => go(-1)} disabled={count < 2} aria-label={t('drawings.previous', 'Previous drawing')}><ChevronLeft className="w-4 h-4" /></button>
        <span className="font-mono tabular-nums">
          {t('drawings.position', '{{n}} / {{total}}', { n: String(Math.min(index, count - 1) + 1), total: String(count) })}
        </span>
        <button type="button" className={TOOL_BUTTON} onClick={() => go(1)} disabled={count < 2} aria-label={t('drawings.next', 'Next drawing')}><ChevronRight className="w-4 h-4" /></button>
        <span className="ml-1 font-mono font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[10rem]">{cur.drawing_no}</span>
        <span className="ml-auto flex flex-wrap items-center gap-1">
          {compare && (
            <button type="button" onClick={() => compare.toggle(code, cur)} disabled={compareFull} aria-pressed={picked}
              title={compareFull ? t('drawings.compareFull', 'At most {{n}} pictures are compared.', { n: String(MAX_COMPARE) }) : undefined}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold disabled:opacity-40 ${picked ? 'bg-blue-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
              <Columns2 className="w-4 h-4" /> {picked ? t('drawings.picked', 'In comparison') : t('drawings.pick', 'Compare')}
            </button>
          )}
          {perms.manageDrawings && cur.id !== undefined && (
            <button type="button" className={`${TOOL_BUTTON} inline-flex items-center gap-1 font-semibold`} disabled={busy}
              onClick={() => void setHidden(cur, !cur.hidden)}>
              {cur.hidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              {cur.hidden ? t('drawings.unhide', 'Show again') : t('drawings.hide', 'Hide')}
            </button>
          )}
          {canRemove && cur.id !== undefined && (
            <button type="button" className={`${TOOL_BUTTON} inline-flex items-center gap-1 font-semibold hover:text-rose-700 dark:hover:text-rose-400`} disabled={busy}
              onClick={() => void remove(cur)}>
              <Trash2 className="w-4 h-4" /> {t('drawings.remove', 'Remove')}
            </button>
          )}
          <a href={apiUrl(cur.url)} download={`${cur.drawing_no}.webp`} className={`${TOOL_BUTTON} inline-flex items-center gap-1 font-semibold`}>
            <Download className="w-4 h-4" /> {t('drawings.download', 'Download')}
          </a>
          {canUpload && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setCropping(true)}
              className={`${TOOL_BUTTON} inline-flex items-center gap-1 font-semibold whitespace-nowrap`}
              title={t('drawings.cropTitle', 'Crop as new picture')}
            >
              <Crop className="w-4 h-4" /> {t('drawings.crop', 'Crop')}
            </button>
          )}
          {addButton}
        </span>
      </div>
      {errorLine}

      {(count > 1 || hiddenCount > 0) && (
        <div className="flex items-center gap-2">
          <div className="flex flex-1 gap-2 overflow-x-auto pb-1">
            {visible.map((img, i) => (
              <div key={`${img.sha256}-${img.id ?? i}`} className="relative shrink-0 w-24">
                <button
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={t('drawings.show', 'Show drawing {{no}}', { no: img.drawing_no })}
                  aria-pressed={img === cur}
                  className={`relative w-full rounded-lg overflow-hidden border bg-white dark:bg-white ${img === cur ? 'border-blue-600 ring-2 ring-blue-600/30' : 'border-slate-200 dark:border-slate-700'} ${img.hidden ? 'opacity-40' : ''}`}
                >
                  <img src={apiUrl(img.thumb_url)} alt="" className="w-full h-14 object-contain" />
                  <div className="text-[10px] font-mono text-slate-600 truncate px-1">{img.drawing_no}</div>
                  {img.source === 'upload' && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-violet-600" />}
                  {compare?.isPicked(code, img) && <Columns2 className="absolute left-1 top-1 h-3.5 w-3.5 text-blue-600" />}
                </button>
                {canUpload && count > 1 && img === cur && img.id !== undefined && (
                  <div className="mt-1 flex items-center justify-center gap-1">
                    <button
                      type="button"
                      disabled={busy || i === 0}
                      onClick={() => void moveImage(i, -1)}
                      aria-label={t('drawings.moveLeft', 'Move picture left')}
                      title={t('drawings.moveLeft', 'Move picture left')}
                      className="rounded border border-slate-200 dark:border-slate-700 p-0.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={busy || i === count - 1}
                      onClick={() => void moveImage(i, 1)}
                      aria-label={t('drawings.moveRight', 'Move picture right')}
                      title={t('drawings.moveRight', 'Move picture right')}
                      className="rounded border border-slate-200 dark:border-slate-700 p-0.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
          {hiddenCount > 0 && perms.manageDrawings && (
            <label className="inline-flex shrink-0 items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
              {t('drawings.showHidden', 'Show hidden ({{n}})', { n: String(hiddenCount) })}
            </label>
          )}
        </div>
      )}
      {fullscreen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={cur.drawing_no}
          className="fixed inset-0 z-[70] flex flex-col bg-slate-950/95 p-3 gap-2"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-slate-200 px-1">
            <span className="font-mono font-bold truncate">{code} · {cur.drawing_no}</span>
            <div className="flex items-center gap-1">
              <ZoomControls zoom={zoom} onZoom={setZoom} onRotate={() => setRotation((r) => (r + 90) % 360)} />
              <span className="mx-1.5 h-4 w-px bg-slate-700" />
              <button type="button" className={`${TOOL_BUTTON} !text-slate-200 hover:!bg-slate-800`} onClick={() => go(-1)} disabled={count < 2} aria-label={t('drawings.previous', 'Previous drawing')}>
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono tabular-nums">
                {t('drawings.position', '{{n}} / {{total}}', { n: String(Math.min(index, count - 1) + 1), total: String(count) })}
              </span>
              <button type="button" className={`${TOOL_BUTTON} !text-slate-200 hover:!bg-slate-800`} onClick={() => go(1)} disabled={count < 2} aria-label={t('drawings.next', 'Next drawing')}>
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setFullscreen(false)}
                aria-label={t('drawings.exitFullscreen', 'Exit fullscreen')}
                title={t('drawings.exitFullscreen', 'Exit fullscreen')}
                className="ml-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold whitespace-nowrap"
              >
                <Minimize2 className="w-3.5 h-3.5" /> {t('drawings.exitFullscreen', 'Exit fullscreen')}
              </button>
            </div>
          </div>
          <ZoomPane
            image={cur}
            zoom={zoom}
            rotation={rotation}
            onZoomChange={setZoom}
            className="flex-1 w-full rounded-xl"
          />
        </div>
      )}
      {cropping && cur && (
        <DrawingCropModal
          image={cur}
          onSave={async (file) => {
            await upload([file]);
          }}
          onClose={() => setCropping(false)}
        />
      )}
    </div>
  );
};
