import { useEffect, useState } from 'react';
import type { DetailTab, DetailTarget } from '../ItemBadges';

const HIGHLIGHT = 'ring-2 ring-blue-500 bg-blue-50/80 dark:bg-blue-950/50 transition-colors';

/** id, focusability and highlight class of a row that a label can point at. */
export type Anchor = (key: string) => { id: string; tabIndex: number; className: string };

/**
 * The open tab, and the row a label clicked in the table points at: the drawer opens on its tab,
 * brings the row into view and highlights it for a moment (the whole tab when no row is given).
 */
export function useDetailFocus(focus: DetailTarget | undefined, focusKey: number | undefined, code: string) {
  const [tab, setTabState] = useState<DetailTab>(focus?.tab ?? 'overview');
  const [highlight, setHighlight] = useState<string | null>(null);
  const goTo = (target: DetailTarget) => {
    setTabState(target.tab);
    setHighlight(target.anchor ?? `tab-${target.tab}`);
  };
  useEffect(() => {
    if (focus) goTo(focus);
    // Only a new click (focusKey) or another item moves the focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, code]);
  useEffect(() => {
    if (!highlight) return;
    const el = document.getElementById(`qd-${highlight}`);
    el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    el?.focus({ preventScroll: true });
    const timer = setTimeout(() => setHighlight(null), 2500);
    return () => clearTimeout(timer);
  }, [highlight, tab]);

  const anchor: Anchor = (key) => ({ id: `qd-${key}`, tabIndex: -1, className: `outline-none rounded-lg ${highlight === key ? HIGHLIGHT : ''}` });
  /** A tab picked by hand: no highlight. */
  const setTab = (next: DetailTab) => {
    setTabState(next);
    setHighlight(null);
  };
  return { tab, setTab, anchor };
}
