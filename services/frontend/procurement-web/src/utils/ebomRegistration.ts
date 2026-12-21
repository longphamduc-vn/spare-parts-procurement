import type { PartsData } from '../types/ebom';

/** Answers whether a code is registered in a process's equipment parts; undefined while unknown. */
export type EbomRegistered = (code: string, process: string) => boolean | undefined;

/**
 * Processes each code is registered in, a substitute group sharing them: buying a substitute of a
 * registered code is buying for the same place.
 */
export function ebomProcessesByCode(data: PartsData): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const groupOf = new Map<string, string>();
  for (const g of data.substitute_groups) for (const c of g.codes) groupOf.set(c, g.id);
  const byGroup = new Map<string, Set<string>>();
  for (const c of data.codes) {
    const own = new Set(c.processes);
    out.set(c.item, own);
    const group = c.substitute_group_id ?? groupOf.get(c.item);
    if (!group) continue;
    const shared = byGroup.get(group) ?? new Set<string>();
    c.processes.forEach((p) => shared.add(p));
    byGroup.set(group, shared);
  }
  for (const [code, group] of groupOf) {
    const shared = byGroup.get(group);
    if (!shared) continue;
    const own = out.get(code) ?? new Set<string>();
    shared.forEach((p) => own.add(p));
    out.set(code, own);
  }
  return out;
}

/** The lookup over loaded EBOM data; no data: every answer is unknown. */
export function ebomRegistered(data: PartsData | null): EbomRegistered {
  if (!data) return () => undefined;
  const byCode = ebomProcessesByCode(data);
  return (code, process) => byCode.get(code)?.has(process) ?? false;
}
