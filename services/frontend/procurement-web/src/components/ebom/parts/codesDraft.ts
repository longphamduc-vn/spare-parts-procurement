/**
 * Edits of the "Codes in use" table kept until Save: the part group of a code (by name, a new name
 * creates the group in the same save) and its item models.
 */
import type { PartCode, PartGroup, PartModel, PartsChanges } from '../../../types/ebom';

export interface CodesDraft {
  /** Code -> part group name after the save; '' takes the code out of its group. */
  groups: ReadonlyMap<string, string>;
  /** Code -> its models after the save. */
  models: ReadonlyMap<string, readonly string[]>;
}

export const EMPTY_CODES_DRAFT: CodesDraft = { groups: new Map(), models: new Map() };

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');

/** The stored part group name of each code. */
export function groupNames(codes: readonly PartCode[], groups: readonly PartGroup[]): Map<string, string> {
  const byId = new Map(groups.map((g) => [g.id, g.name]));
  return new Map(codes.map((c) => [c.item, c.part_group_id === null ? '' : byId.get(c.part_group_id) ?? '']));
}

export function setGroup(draft: CodesDraft, stored: string, item: string, name: string): CodesDraft {
  const groups = new Map(draft.groups);
  if (name.trim().toLowerCase() === stored.toLowerCase()) groups.delete(item);
  else groups.set(item, name.trim());
  return { ...draft, groups };
}

export function setModels(draft: CodesDraft, stored: readonly string[], item: string, next: readonly string[]): CodesDraft {
  const models = new Map(draft.models);
  if (same(stored, next)) models.delete(item);
  else models.set(item, [...next]);
  return { ...draft, models };
}

export const draftCount = (draft: CodesDraft) => new Set([...draft.groups.keys(), ...draft.models.keys()]).size;

/** The save of the draft: new part groups first, then the codes' groups and models. */
export function codesChanges(draft: CodesDraft, codes: readonly PartCode[], groups: readonly PartGroup[]): Partial<PartsChanges> {
  const byItem = new Map(codes.map((c) => [c.item, c]));
  const known = new Set(groups.map((g) => g.name.toLowerCase()));
  const created = new Map<string, string>();
  const items: PartsChanges['item_parts'] = [];
  const deletes: string[] = [];
  for (const [item, name] of draft.groups) {
    const code = byItem.get(item);
    if (!name) {
      if (code && code.part_group_id !== null) deletes.push(item);
      continue;
    }
    if (!known.has(name.toLowerCase())) created.set(name.toLowerCase(), name);
    items.push({ item, group: name, updated_at: code?.part_updated_at ?? null });
  }
  const adds: PartsChanges['model_adds'] = [];
  const removes: PartsChanges['model_removes'] = [];
  for (const [item, next] of draft.models) {
    const stored = byItem.get(item)?.models ?? [];
    next.filter((m) => !stored.includes(m)).forEach((model_code) => adds.push({ item, model_code }));
    stored.filter((m) => !next.includes(m)).forEach((model_code) => removes.push({ item, model_code }));
  }
  const part_groups = [...created.values()].map((name) => ({ id: null, name, note: '', updated_at: null }));
  return { part_groups, item_parts: items, item_part_deletes: deletes, model_adds: adds, model_removes: removes };
}

/** Models given to codes in the draft that no line makes or keeps: rows of those codes would never count. */
export function modelsOnNoLine(draft: CodesDraft, models: readonly PartModel[]): string[] {
  const idle = new Set(models.filter((m) => !m.lines.length && !m.idle_lines.length).map((m) => m.model_code));
  return [...new Set([...draft.models.values()].flat().filter((m) => idle.has(m)))].sort();
}

export type CodeChip = 'all' | 'noGroup' | 'models' | 'stopped';
export const CODE_CHIPS: readonly CodeChip[] = ['all', 'noGroup', 'models', 'stopped'];

export function matchesChip(code: PartCode, group: string, chip: CodeChip): boolean {
  if (chip === 'noGroup') return !group;
  if (chip === 'models') return code.models.length > 0;
  if (chip === 'stopped') return code.stop_po || code.disuse;
  return true;
}

export function matchesFind(code: PartCode, group: string, find: string): boolean {
  const q = find.trim().toLowerCase();
  return !q || [code.item, code.desc, code.catalog_group, group, ...code.models].some((v) => v.toLowerCase().includes(q));
}
