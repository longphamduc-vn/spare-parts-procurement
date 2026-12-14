import { isAnyProcess } from '../../utils/masterData';

/** Amounts in the leader session keep cents (the overview tables round them). */
export const usd = (n: number) => `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

export const processLabel = (p?: string) => (!p ? '—' : isAnyProcess(p) ? 'Any process' : p);

export const muted = 'text-[11px] text-slate-500 dark:text-slate-400';

/** ``set`` with ``key`` added, or removed when it was there. */
export function toggled(set: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}
