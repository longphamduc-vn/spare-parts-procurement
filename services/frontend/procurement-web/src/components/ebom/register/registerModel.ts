/** What the Register tab computes from a process's EBOM: the tree, similar targets, suggestions. */
import type { EbomItemInfo, EbomProcess, EbomReqType, EbomTarget } from '../../../types/ebom';
import type { ShownRow } from './registerDraft';

/** Characters of a machine and of a unit in an EM No. */
export const MACHINE_LEN = 10;
export const UNIT_LEN = 12;

export const machineOf = (code: string) => code.slice(0, MACHINE_LEN);

/** The path of a target: machine › unit › assembly names. */
export const pathOf = (t: EbomTarget) => [t.machine, t.unit, t.assembly].filter(Boolean).join(' › ');

/** What users read for a target: its path and line. The EM No is only a tooltip. */
export const labelOf = (t: EbomTarget) => (t.line_id ? `${pathOf(t)} · ${t.line_id}` : pathOf(t));

/** The label of a target code of the process (the code itself when it is not a target any more). */
export function labelOfCode(targets: readonly EbomTarget[], code: string): string {
  const t = targets.find((x) => x.code === code);
  return t ? labelOf(t) : code;
}

/** Targets directly under `code`: units of a machine, assemblies of a unit (or of a machine without units). */
export function childrenOf(targets: readonly EbomTarget[], code: string): EbomTarget[] {
  const under = targets.filter((t) => t.code !== code && t.code.startsWith(code));
  if (code.length === MACHINE_LEN) {
    const units = under.filter((t) => t.level === 'UNIT');
    return [...units, ...under.filter((t) => t.level === 'ASSEMBLY' && !units.some((u) => t.code.startsWith(u.code)))];
  }
  return under.filter((t) => t.level === 'ASSEMBLY');
}

/** Targets of the same machine name (without line number), unit and assembly elsewhere in the process. */
export const similarOf = (targets: readonly EbomTarget[], t: EbomTarget) => targets.filter((x) => x.code !== t.code && x.similar_key === t.similar_key);

export interface Suggestion {
  item: string;
  /** How many similar targets hold it. */
  holders: number;
  /** Their most usual quantity. */
  qty: number;
}

const mostUsual = (values: readonly number[]) => {
  const counts = new Map<number, number>();
  values.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 1;
};

const family = (infos: ReadonlyMap<string, EbomItemInfo>, item: string) => infos.get(item)?.substitute_group_id ?? item;

/** Codes the similar targets have and this one lacks (substitute codes count as one), most held first. */
export function suggestionsFor(rows: readonly ShownRow[], infos: ReadonlyMap<string, EbomItemInfo>, target: string, similar: readonly EbomTarget[]): Suggestion[] {
  const live = rows.filter((r) => r.state !== 'deleted');
  const have = new Set(live.filter((r) => r.target_code === target).map((r) => family(infos, r.item)));
  const codes = new Set(similar.map((s) => s.code));
  const byFamily = new Map<string, { item: string; qtys: number[] }>();
  for (const r of live) {
    const f = family(infos, r.item);
    if (!codes.has(r.target_code) || have.has(f)) continue;
    const entry = byFamily.get(f) ?? { item: r.item, qtys: [] };
    entry.qtys.push(r.qty);
    byFamily.set(f, entry);
  }
  return [...byFamily.values()].map((e) => ({ item: e.item, holders: e.qtys.length, qty: mostUsual(e.qtys) })).sort((a, b) => b.holders - a.holders || a.item.localeCompare(b.item));
}

/** How many of the similar targets hold the code (or one of its substitute codes). */
export function holders(rows: readonly ShownRow[], infos: ReadonlyMap<string, EbomItemInfo>, item: string, similar: readonly EbomTarget[]): number {
  const f = family(infos, item);
  const codes = new Set(similar.map((s) => s.code));
  return new Set(rows.filter((r) => r.state !== 'deleted' && codes.has(r.target_code) && family(infos, r.item) === f).map((r) => r.target_code)).size;
}

export interface ReqOnTarget {
  type: EbomReqType;
  /** Targets of the type around this one, and whether each is met (as last saved). */
  targets: { target_code: string; met: boolean }[];
}

/** Required types attached at, under or above `code` (a machine's types are listed on its assemblies too). */
export function reqTypesAround(data: EbomProcess, code: string): ReqOnTarget[] {
  const related = (t: string) => t.startsWith(code) || code.startsWith(t) || machineOf(t) === machineOf(code);
  return data.req_types
    .map((type) => ({ type, targets: type.targets.filter((t) => related(t.target_code)) }))
    .filter((r) => r.targets.length > 0);
}

/** Missing required types of a machine (its own attachments and those under it). */
export const missingOf = (data: EbomProcess, machine: string) =>
  data.req_types.filter((t) => t.targets.some((x) => x.target_code.startsWith(machine) && !x.met)).map((t) => t.name);

/** Machines of the line filter with the machine or something under it matching the search. */
export function shownMachines(targets: readonly EbomTarget[], line: string, search: string, rows: readonly ShownRow[]): EbomTarget[] {
  return targets.filter((m) => m.level === 'MACHINE' && (!line || m.line_id === line)
    && targets.some((x) => x.code.startsWith(m.code) && matchesSearch(x, search, rows)));
}

/** A target matches the search on its code, names or the codes of its rows. */
export function matchesSearch(t: EbomTarget, q: string, rows: readonly ShownRow[]): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  if ([t.code, t.machine, t.unit, t.assembly].some((v) => v.toLowerCase().includes(s))) return true;
  return rows.some((r) => r.target_code.startsWith(t.code) && r.item.toLowerCase().includes(s));
}
