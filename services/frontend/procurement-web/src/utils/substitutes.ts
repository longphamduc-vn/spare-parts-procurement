import type { NexacroItemInfo } from '../data/nexacroItems';
import type { SubstituteDirection, SubstituteGroup, SubstituteType } from '../types/replenishment';
import { ERRORS_COLUMN } from './importErrors';

export type ItemLookup = (code: string) => NexacroItemInfo | null;

/** True when a new PO for this item would be rejected by its interlocks. */
export function isPurchaseBlocked(item: NexacroItemInfo): boolean {
  return item.interlock_stop_po || item.interlock_disuse;
}

/** Map each code to the group that contains it. */
export function indexGroups(groups: readonly SubstituteGroup[]): Map<string, SubstituteGroup> {
  const map = new Map<string, SubstituteGroup>();
  for (const g of groups) {
    for (const c of g.codes) map.set(c, g);
  }
  return map;
}

/**
 * Codes that can stand in for `code`.
 * TWO_WAY: every other member. ONE_WAY (e.g. EOL code -> replacement): the
 * primary can stand in for any member, but nothing stands in for the primary.
 */
export function substitutesFor(code: string, group: SubstituteGroup | undefined): string[] {
  if (!group || !group.codes.includes(code)) return [];
  if (group.direction === 'ONE_WAY') {
    return code === group.primaryCode ? [] : [group.primaryCode];
  }
  return group.codes.filter((c) => c !== code);
}

/** Sum available and WH2-transferable stock over the code and its substitutes. */
export function pooledStock(
  code: string,
  group: SubstituteGroup | undefined,
  lookup: ItemLookup,
): { available: number; transfer: number } {
  let available = 0;
  let transfer = 0;
  for (const c of [code, ...substitutesFor(code, group)]) {
    const item = lookup(c);
    if (!item) continue;
    available += item.available_qty;
    transfer += item.transfer_qty;
  }
  return { available, transfer };
}

/**
 * Code to actually buy: the group's primary code when purchasable, otherwise
 * the cheapest purchasable substitute, otherwise the requested code itself
 * (the caller then reports it as blocked).
 */
export function pickPurchaseCode(code: string, group: SubstituteGroup | undefined, lookup: ItemLookup): string {
  const candidates = [code, ...substitutesFor(code, group)];
  const preferred = group && candidates.includes(group.primaryCode) ? group.primaryCode : code;
  const preferredItem = lookup(preferred);
  if (preferredItem && !isPurchaseBlocked(preferredItem)) return preferred;

  const open = candidates
    .map((c) => lookup(c))
    .filter((i): i is NexacroItemInfo => i !== null && !isPurchaseBlocked(i))
    .sort((a, b) => a.unit_price_sp - b.unit_price_sp);
  return open[0]?.item_code ?? code;
}

export interface GroupValidationError {
  code: string;
  otherGroupName: string;
}

/** Codes that already belong to a different group; a code may only be in one group. */
export function findGroupConflicts(
  codes: readonly string[],
  groups: readonly SubstituteGroup[],
  editingGroupId?: string,
): GroupValidationError[] {
  const index = indexGroups(groups.filter((g) => g.id !== editingGroupId));
  return codes
    .filter((c) => index.has(c))
    .map((c) => ({ code: c, otherGroupName: index.get(c)!.name }));
}

export interface GroupProposal {
  codes: string[];
  primaryCode: string;
  direction: 'TWO_WAY' | 'ONE_WAY';
  reason: string;
}

/**
 * Propose groups from the EMS mapping fields (CI, EOL replacement, duplicate).
 * Linked codes are merged into connected sets; codes already grouped are skipped.
 * EOL links produce ONE_WAY groups whose primary is the replacement code.
 */
export function proposeGroupsFromEms(
  items: readonly NexacroItemInfo[],
  existing: readonly SubstituteGroup[],
): GroupProposal[] {
  const known = new Set(items.map((i) => i.item_code));
  const grouped = indexGroups(existing);
  const parent = new Map<string, string>();
  const find = (c: string): string => {
    let root = c;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(c, root);
    return root;
  };
  const union = (a: string, b: string) => {
    for (const c of [a, b]) if (!parent.has(c)) parent.set(c, c);
    parent.set(find(a), find(b));
  };

  const eolTargets = new Map<string, string>();
  for (const item of items) {
    const links = [item.ci_code, item.eol_replacement_code, item.duplicate_code];
    for (const link of links) {
      if (link && link !== item.item_code && known.has(link)) union(item.item_code, link);
    }
    if (item.eol_replacement_code && known.has(item.eol_replacement_code)) {
      eolTargets.set(item.item_code, item.eol_replacement_code);
    }
  }

  const sets = new Map<string, string[]>();
  for (const code of parent.keys()) {
    const root = find(code);
    sets.set(root, [...(sets.get(root) ?? []), code]);
  }

  const proposals: GroupProposal[] = [];
  for (const codes of sets.values()) {
    if (codes.length < 2 || codes.some((c) => grouped.has(c))) continue;
    codes.sort();
    const eolSource = codes.find((c) => eolTargets.has(c));
    if (eolSource) {
      proposals.push({
        codes,
        primaryCode: eolTargets.get(eolSource)!,
        direction: 'ONE_WAY',
        reason: `EMS EOL replacement: ${eolSource} -> ${eolTargets.get(eolSource)}`,
      });
    } else {
      proposals.push({ codes, primaryCode: codes[0], direction: 'TWO_WAY', reason: 'EMS CI / duplicate mapping' });
    }
  }
  return proposals;
}

export interface SubstituteOption {
  code: string;
  relation: SubstituteType;
  item: NexacroItemInfo | null;
  /** A new PO for it would be refused (Stop PO / Disuse), or it is not in the catalog. */
  blocked: boolean;
}

export const RELATION_LABEL: Record<SubstituteType, string> = {
  CI: 'CI code',
  EOL: 'EOL replacement',
  DUP: 'Duplicate code',
  GROUP: 'Substitute group',
  CUSTOM: 'Other code',
};

/**
 * Codes that can be bought instead of `item`: the EMS CI, EOL replacement and
 * duplicate codes, then the substitute group members. One entry per code.
 */
export function substituteOptions(item: NexacroItemInfo, group: SubstituteGroup | undefined, lookup: ItemLookup): SubstituteOption[] {
  const seen = new Set<string>([item.item_code]);
  const out: SubstituteOption[] = [];
  const add = (code: string | undefined, relation: SubstituteType) => {
    const c = code?.trim().toUpperCase();
    if (!c || seen.has(c)) return;
    seen.add(c);
    const found = lookup(c);
    out.push({ code: c, relation, item: found, blocked: !found || isPurchaseBlocked(found) });
  };
  add(item.ci_code, 'CI');
  add(item.eol_replacement_code, 'EOL');
  add(item.duplicate_code, 'DUP');
  for (const c of substitutesFor(item.item_code, group)) add(c, 'GROUP');
  return out;
}

/** One group read from a substitute list import. */
export interface SubstituteImportGroup {
  /** First file line of the group (1-based, header included). */
  line: number;
  /** Every file line of the group (one per code in the long layout). */
  lines: number[];
  name: string;
  codes: string[];
  primaryCode: string;
  direction: SubstituteDirection;
  note?: string;
  status: 'NEW' | 'UPDATE' | 'ERROR';
  errors: string[];
  /** Existing group that is extended (UPDATE). */
  targetId?: string;
}

const GROUP_COLUMNS = ['substitute_group', 'group', 'group_name'];
const CODE_COLUMNS = ['item_code', 'qcode', 'q_code', 'code', 'item'];
const PRIMARY_COLUMNS = ['primary', 'group_primary'];
const header = (cell: string) => cell.trim().toLowerCase().replace(/[\s-]+/g, '_');
const isYes = (v: string | undefined) => /^(y|yes|1|true|x)$/i.test(v?.trim() ?? '');

/** Template of the long layout: one row per code, rows with the same group form one group. */
export const SUBSTITUTE_TEMPLATE: string[][] = [
  ['Group', 'Q-Code', 'Primary', 'Direction', 'Note'],
  ['AIR-HOSE-6MM', 'QCAB07457', 'Y', 'TWO_WAY', 'Same fit, approved by QA'],
  ['AIR-HOSE-6MM', 'QDAB76216', '', '', ''],
];

/** The groups as template rows (one row per code, header first), so an export imports back. */
export function exportGroupsTable(groups: readonly SubstituteGroup[]): string[][] {
  const rows = [SUBSTITUTE_TEMPLATE[0]];
  for (const g of groups) {
    g.codes.forEach((code, i) =>
      rows.push([g.name, code, code === g.primaryCode ? 'Y' : '', i === 0 ? g.direction : '', i === 0 ? (g.note ?? '') : '']),
    );
  }
  return rows;
}

/**
 * Read a list of interchangeable Q-Codes (LEC import). Two layouts are accepted:
 * - long: a header with a group column (substitute_group / group), one row per code, with
 *   optional primary (Y), direction (TWO_WAY / ONE_WAY) and note columns;
 * - wide: no header, one row per group, every cell a code; the first code is the primary of a new group.
 * A group that shares its name, or any of its codes, with an existing group extends that
 * group (codes are added). Codes may only be in one group.
 */
export function previewSubstituteImport(
  rows: readonly (readonly string[])[],
  // Only whether a code is known matters here (the EBOM screen knows codes, not their EMS rows).
  ctx: { lookup: (code: string) => unknown; groups: readonly SubstituteGroup[] },
): SubstituteImportGroup[] {
  const normalize = (c: string) => c.trim().toUpperCase();
  const head = (rows[0] ?? []).map(header);
  const groupCol = head.findIndex((h) => GROUP_COLUMNS.includes(h));
  const drafts: { line: number; lines: number[]; name: string; codes: string[]; primary?: string; firstCode?: string; direction?: string; note?: string }[] = [];

  if (groupCol >= 0) {
    const codeCol = head.findIndex((h) => CODE_COLUMNS.includes(h));
    const primaryCol = head.findIndex((h) => PRIMARY_COLUMNS.includes(h));
    const directionCol = head.indexOf('direction');
    const noteCol = head.indexOf('note');
    const byName = new Map<string, (typeof drafts)[number]>();
    rows.slice(1).forEach((row, i) => {
      const name = row[groupCol]?.trim() ?? '';
      const code = codeCol >= 0 ? normalize(row[codeCol] ?? '') : '';
      if (!name && !code) return;
      const key = name.toLowerCase();
      let d = byName.get(key);
      if (!d) {
        d = { line: i + 2, lines: [], name, codes: [] };
        byName.set(key, d);
        drafts.push(d);
      }
      d.lines.push(i + 2);
      if (code && !d.codes.includes(code)) d.codes.push(code);
      if (code && primaryCol >= 0 && isYes(row[primaryCol])) d.primary = code;
      if (directionCol >= 0 && row[directionCol]?.trim()) d.direction = row[directionCol].trim().toUpperCase();
      if (noteCol >= 0 && row[noteCol]?.trim()) d.note = row[noteCol].trim();
    });
  } else {
    // Skip a header row such as "code 1, code 2" in the wide layout.
    const start = rows[0]?.every((c) => !c.trim() || !ctx.lookup(normalize(c))) && rows[0]?.some((c) => /code/i.test(c)) ? 1 : 0;
    // The error file (Download rows with errors) adds a messages column: not codes.
    const errorsCol = start ? head.indexOf(ERRORS_COLUMN) : -1;
    rows.slice(start).forEach((row, i) => {
      const codes = [...new Set(row.filter((_, j) => j !== errorsCol).map(normalize).filter(Boolean))];
      if (codes.length) drafts.push({ line: i + 1 + start, lines: [i + 1 + start], name: '', codes, firstCode: codes[0] });
    });
  }

  const existingByCode = indexGroups(ctx.groups);
  const seenInFile = new Map<string, number>();
  const targetLine = new Map<string, number>();
  return drafts.map((d) => {
    const errors: string[] = [];
    const named = d.name ? ctx.groups.find((g) => g.name.toLowerCase() === d.name.toLowerCase()) : undefined;
    const touched = [...new Set(d.codes.map((c) => existingByCode.get(c)).filter((g): g is SubstituteGroup => Boolean(g)))];
    const target = named ?? (touched.length === 1 ? touched[0] : undefined);
    if (target) {
      const earlier = targetLine.get(target.id);
      if (earlier !== undefined) errors.push(`Group "${target.name}" is already extended on line ${earlier}`);
      else targetLine.set(target.id, d.line);
    }
    for (const g of touched) {
      if (g.id !== target?.id) errors.push(`${d.codes.filter((c) => existingByCode.get(c)?.id === g.id).join(', ')} already in group "${g.name}"`);
    }
    const unknown = d.codes.filter((c) => !ctx.lookup(c));
    if (unknown.length) errors.push(`Not in catalog: ${unknown.join(', ')}`);
    for (const c of d.codes) {
      const other = seenInFile.get(c);
      if (other !== undefined) errors.push(`${c} is also in the group on line ${other}`);
      else seenInFile.set(c, d.line);
    }
    if (!d.name && groupCol >= 0) errors.push('Group name is empty');
    const codes = target ? [...new Set([...target.codes, ...d.codes])] : d.codes;
    if (codes.length < 2) errors.push('A group needs at least two codes');
    const direction: SubstituteDirection =
      d.direction === 'ONE_WAY' || d.direction === 'TWO_WAY' ? d.direction : target?.direction ?? 'TWO_WAY';
    if (d.direction && d.direction !== 'ONE_WAY' && d.direction !== 'TWO_WAY') errors.push(`Direction ${d.direction} is not TWO_WAY or ONE_WAY`);
    // An explicit primary wins; the first code of a row only applies to a new group.
    const primaryCode = d.primary ?? target?.primaryCode ?? d.firstCode ?? codes[0] ?? '';
    return {
      line: d.line,
      lines: d.lines,
      name: target?.name ?? (d.name || `LEC-${primaryCode}`),
      codes,
      primaryCode,
      direction,
      note: d.note ?? target?.note,
      status: errors.length ? 'ERROR' : target ? 'UPDATE' : 'NEW',
      errors,
      targetId: target?.id,
    };
  });
}
