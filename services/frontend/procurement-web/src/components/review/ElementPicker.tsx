import React, { useEffect, useRef, useState } from 'react';
import { Crosshair } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getElementLabel, getElementSelector } from './selector';

const isWidget = (target: EventTarget | null) =>
  target instanceof Element && Boolean(target.closest('[data-review-widget="true"]'));

/**
 * While shown: outlines the element under the mouse; a click picks it (its selector and label),
 * Esc or Cancel gives up. Clicks on the widget itself are left alone.
 */
export const ElementPicker: React.FC<{ onPick: (selector: string, label: string) => void; onCancel: () => void }> = ({ onPick, onCancel }) => {
  const { t } = useLanguage();
  const [hoverRect, setHoverRect] = useState<DOMRect | null>(null);
  // The listeners are added once; they call the latest callbacks.
  const callbacks = useRef({ onPick, onCancel });
  callbacks.current = { onPick, onCancel };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (isWidget(e.target)) setHoverRect(null);
      else if (e.target instanceof Element) setHoverRect(e.target.getBoundingClientRect());
    };
    const onClick = (e: MouseEvent) => {
      if (isWidget(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.target instanceof Element) callbacks.current.onPick(getElementSelector(e.target), getElementLabel(e.target));
      else callbacks.current.onCancel();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') callbacks.current.onCancel();
    };
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, []);

  return (
    <>
      {hoverRect && (
        <div
          className="fixed pointer-events-none z-[70] border-2 border-blue-500 bg-blue-500/10 rounded transition-all duration-75"
          style={{ top: hoverRect.top, left: hoverRect.left, width: hoverRect.width, height: hoverRect.height }}
        />
      )}
      <div
        data-review-widget="true"
        className="fixed top-4 left-1/2 -translate-x-1/2 z-[80] flex items-center gap-3 px-4 py-2 rounded-full bg-slate-900 text-white shadow-2xl text-xs font-semibold"
      >
        <Crosshair className="w-4 h-4 text-blue-400 animate-pulse" />
        <span>{t('reviewWidget.pickingBanner', 'Click any element on the page to pin a note (press Esc to cancel)')}</span>
        <button type="button" onClick={onCancel} className="px-2 py-0.5 rounded-full bg-slate-700 hover:bg-slate-600 text-[11px]">
          {t('reviewWidget.cancel', 'Cancel')}
        </button>
      </div>
    </>
  );
};
