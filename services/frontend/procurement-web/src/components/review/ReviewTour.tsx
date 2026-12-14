import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, ChevronLeft, ChevronRight, Compass, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { findElement } from './selector';
import { routeLabel, type ReviewItem } from './types';

/**
 * The guide walkthrough: opens the page of the step, clicks what the step needs clicked, puts a
 * spotlight on its element and shows the step card with Prev / Next.
 */
export const ReviewTour: React.FC<{ steps: ReviewItem[]; index: number; onIndex: (index: number | null) => void }> = ({ steps, index, onIndex }) => {
  const { t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [tourRect, setTourRect] = useState<DOMRect | null>(null);
  const step = steps[index];

  useEffect(() => {
    if (!step) {
      onIndex(null);
      return undefined;
    }
    if (location.pathname !== step.route) navigate(step.route);

    const locate = () => {
      const el = findElement(step.selector);
      if (!el) {
        setTourRect(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      const tall = rect.height > window.innerHeight * 0.65;
      el.scrollIntoView({ behavior: 'smooth', block: tall ? 'start' : 'center' });
      const next = el.getBoundingClientRect();
      if (tall) {
        const clampedH = Math.max(80, Math.min(next.height, window.innerHeight - Math.max(0, next.top) - 24));
        setTourRect(new DOMRect(next.left, Math.max(8, next.top), next.width, clampedH));
      } else {
        setTourRect(next);
      }
    };

    const t0 = step.clickSelector ? window.setTimeout(() => findElement(step.clickSelector)?.click(), 100) : undefined;
    const t1 = window.setTimeout(locate, 220);
    const t2 = window.setTimeout(locate, 550);
    window.addEventListener('scroll', locate, true);
    window.addEventListener('resize', locate);
    return () => {
      if (t0 !== undefined) window.clearTimeout(t0);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('scroll', locate, true);
      window.removeEventListener('resize', locate);
    };
  }, [step, onIndex, location.pathname, navigate]);

  if (!step) return null;
  return (
    <>
      {tourRect && (
        <div
          className="fixed pointer-events-none z-[65] rounded-xl border-2 border-blue-500 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)] transition-all duration-300"
          style={{
            top: tourRect.top - 4,
            left: tourRect.left - 4,
            width: tourRect.width + 8,
            height: tourRect.height + 8,
          }}
        />
      )}
      <div
        data-review-widget="true"
        className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[75] w-[92vw] max-w-lg rounded-2xl bg-surface dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-4 text-xs space-y-3"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase text-blue-600 dark:text-blue-400">
              <Compass className="w-3.5 h-3.5" />
              <span>
                {t('reviewWidget.tourHeader', 'Guide · Step {{current}} / {{total}}', { current: index + 1, total: steps.length })}
              </span>
              <span className="text-slate-500 dark:text-slate-400">· {routeLabel(step.route)}</span>
            </div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">{step.title}</h4>
          </div>
          <button
            type="button"
            onClick={() => onIndex(null)}
            className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-400"
            aria-label={t('reviewWidget.close', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {step.comment && (
          <p className="text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed max-h-[38vh] overflow-y-auto pr-1">{step.comment}</p>
        )}
        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onIndex(index - 1)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold disabled:opacity-40"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> {t('reviewWidget.prev', 'Prev')}
          </button>
          <div className="flex items-center gap-1">
            {steps.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onIndex(idx)}
                className={`w-2 h-2 rounded-full ${idx === index ? 'bg-blue-600 w-4' : 'bg-slate-300 dark:bg-slate-700'} transition-all`}
                aria-label={`${idx + 1}`}
              />
            ))}
          </div>
          {index < steps.length - 1 ? (
            <button
              type="button"
              onClick={() => onIndex(index + 1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold"
            >
              {t('reviewWidget.next', 'Next')} <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onIndex(null)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> {t('reviewWidget.finish', 'Finish')}
            </button>
          )}
        </div>
      </div>
    </>
  );
};
