import React, { useEffect, useState } from 'react';
import { findElement } from './selector';
import type { ReviewItem, ReviewStatus } from './types';

interface PinRect {
  id: string;
  index: number;
  top: number;
  left: number;
  title: string;
  status: ReviewStatus;
}

const PIN_COLOUR: Record<ReviewStatus, string> = {
  APPROVED: 'bg-emerald-700',
  READY: 'bg-indigo-600',
  IN_PROGRESS: 'bg-amber-500',
  TODO: 'bg-rose-600',
};

/** Where the pinned elements of the page are now; followed on scroll, resize and every 800 ms. */
function usePinRects(items: ReviewItem[]): PinRect[] {
  const [rects, setRects] = useState<PinRect[]>([]);
  useEffect(() => {
    const update = () => {
      const next: PinRect[] = [];
      items.forEach((item, idx) => {
        const el = findElement(item.selector);
        if (!el) return;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return;
        next.push({
          id: item.id,
          index: idx + 1,
          top: Math.max(8, r.top - 10),
          left: Math.min(window.innerWidth - 28, r.right - 10),
          title: item.title,
          status: item.status,
        });
      });
      setRects(next);
    };
    update();
    const timer = window.setInterval(update, 800);
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [items]);
  return rects;
}

/** Numbered pins on the elements the notes of this page point at. */
export const ReviewPins: React.FC<{ items: ReviewItem[]; selectedId: string | null; onSelect: (id: string) => void }> = ({ items, selectedId, onSelect }) => {
  const rects = usePinRects(items);
  return (
    <>
      {rects.map((p) => (
        <button
          key={p.id}
          type="button"
          data-review-widget="true"
          title={p.title}
          onClick={() => onSelect(p.id)}
          style={{ top: p.top, left: p.left }}
          className={`fixed z-30 w-6 h-6 rounded-full text-[11px] font-bold text-white shadow-lg flex items-center justify-center border-2 border-white dark:border-slate-900 transition-transform hover:scale-110 ${
            PIN_COLOUR[p.status]
          } ${selectedId === p.id ? 'ring-2 ring-blue-400 scale-110' : ''}`}
        >
          {p.index}
        </button>
      ))}
    </>
  );
};
