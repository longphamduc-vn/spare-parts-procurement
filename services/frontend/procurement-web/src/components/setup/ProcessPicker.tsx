import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { inputClass } from '../common/Drawer';
import { useProcessName } from './processNames';

export interface ProcessPickerProps {
  /** The picked processes, in their order. */
  value: readonly string[];
  /** The processes that may be picked, in the order they are offered. */
  choices: readonly string[];
  onChange: (next: string[]) => void;
  /** The picked order is the user's (a team's processes): moved up and down, a new one goes last. */
  ordered?: boolean;
  disabled?: boolean;
  /** Names the field for screen readers ("Processes of 62074"). */
  label: string;
  /** Other values than processes (models of a code): how each reads, and the text when none is picked. */
  nameOf?: (value: string) => string;
  noneText?: string;
}

/** Where the list opens: under the field, or above it near the bottom of the window. */
type Place = { left: number; top?: number; bottom?: number };

function placeOf(field: HTMLElement): Place {
  const r = field.getBoundingClientRect();
  return r.bottom > window.innerHeight * 0.6 ? { left: r.left, bottom: window.innerHeight - r.top + 4 } : { left: r.left, top: r.bottom + 4 };
}

/** Open while the field is focused; closes on a click outside, Escape or a scroll (it would drift). */
function usePopover() {
  const field = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  useEffect(() => {
    if (!place) return;
    const close = () => setPlace(null);
    const outside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!list.current?.contains(target) && !field.current?.contains(target)) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const scrolled = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    document.addEventListener('scroll', scrolled, true);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
      document.removeEventListener('scroll', scrolled, true);
    };
  }, [place]);
  const toggle = () => setPlace((p) => (p || !field.current ? null : placeOf(field.current)));
  return { field, list, place, toggle };
}

const move = (list: readonly string[], i: number, by: number): string[] => {
  const next = [...list];
  [next[i], next[i + by]] = [next[i + by], next[i]];
  return next;
};

const ROW = 'flex items-center gap-2 px-2 py-1 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700';
const ICON = 'p-0.5 rounded text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-600 disabled:opacity-30';

/**
 * Processes picked from a drop-down list of ticks; closed, the field reads the picked names. A pick
 * no longer offered (its team dropped it) stays listed, struck through, so it can be taken off.
 */
export const ProcessPicker: React.FC<ProcessPickerProps> = ({ value, choices, onChange, ordered = false, disabled = false, label, nameOf: nameOfValue, noneText }) => {
  const { t } = useLanguage();
  const processName = useProcessName();
  const nameOf = nameOfValue ?? processName;
  const { field, list, place, toggle } = usePopover();
  const outside = value.filter((p) => !choices.includes(p));
  const shown = ordered ? [...value, ...choices.filter((p) => !value.includes(p))] : [...choices, ...outside];
  const text = value.map(nameOf).join(', ');
  const pick = (p: string) => {
    if (value.includes(p)) onChange(value.filter((x) => x !== p));
    else onChange(ordered ? [...value, p] : [...choices.filter((x) => x === p || value.includes(x)), ...outside]);
  };
  return (
    <>
      <button ref={field} type="button" disabled={disabled} onClick={toggle} aria-haspopup="true" aria-expanded={place !== null} aria-label={label} title={text || undefined} className={`${inputClass} !py-1 flex items-center gap-1 text-left disabled:opacity-60`}>
        <span className={`flex-1 truncate ${text ? '' : 'text-slate-500 dark:text-slate-400'}`}>{text || noneText || t('setup.processPicker.none')}</span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
      </button>
      {place && (
        <div ref={list} role="group" aria-label={label} style={place} className="fixed z-50 min-w-[14rem] max-h-72 overflow-auto py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-2xl">
          {shown.length === 0 && <div className="px-2 py-1 text-xs text-slate-500 dark:text-slate-400">{t('setup.processPicker.empty')}</div>}
          {shown.map((p) => {
            const on = value.includes(p);
            const i = value.indexOf(p);
            const gone = !choices.includes(p);
            return (
              <div key={p} className={ROW} title={gone ? t('setup.org.processOutside') : undefined}>
                <label className="flex flex-1 items-center gap-2 cursor-pointer min-w-0">
                  <input type="checkbox" checked={on} onChange={() => pick(p)} />
                  {ordered && on && <span className="tabular-nums text-slate-500 dark:text-slate-400">{i + 1}.</span>}
                  <span className={`truncate ${gone ? 'line-through' : ''}`}>{nameOf(p)}</span>
                </label>
                {ordered && on && (
                  <>
                    <button type="button" className={ICON} disabled={i === 0} onClick={() => onChange(move(value, i, -1))} aria-label={t('setup.org.moveEarlier', { name: nameOf(p) })}>
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button type="button" className={ICON} disabled={i === value.length - 1} onClick={() => onChange(move(value, i, 1))} aria-label={t('setup.org.moveLater', { name: nameOf(p) })}>
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
};
