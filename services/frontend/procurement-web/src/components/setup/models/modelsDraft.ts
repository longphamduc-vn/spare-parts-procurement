/**
 * Production models as edited on screen (design v7 `production_model`): one row per line, process
 * and model, with a "planned" flag. A stored row changes only its flag; a new row picks its line,
 * process and model. Changes stay on screen until Save sends them in one batch.
 */
import { modelKey, type ApiProductionModel, type ApiProductionModelIn } from '../../../services/modelsApi';
import type { LineConfig } from '../../../types/masterData';
import type { Scope } from '../ScopeFilter';

export interface NewModel {
  line: string;
  process: string;
  model: string;
  isPlanned: boolean;
}

export interface ModelsDraft {
  /** Planned flags changed on stored rows, by key. */
  edits: ReadonlyMap<string, boolean>;
  /** New rows by a key of the screen (`new:n`). */
  added: ReadonlyMap<string, NewModel>;
  deleted: ReadonlySet<string>;
}

export const EMPTY_DRAFT: ModelsDraft = { edits: new Map(), added: new Map(), deleted: new Set() };

export interface ModelLine extends NewModel {
  key: string;
  stored?: ApiProductionModel;
  isNew: boolean;
  changed: boolean;
  deleted: boolean;
}

export type ModelProblem = 'REQUIRED' | 'NOT_ON_LINE' | 'DUPLICATE';

export function modelLines(items: readonly ApiProductionModel[], draft: ModelsDraft): ModelLine[] {
  const added = [...draft.added].map(([key, m]): ModelLine => ({ ...m, key, isNew: true, changed: true, deleted: false }));
  const stored = items.map((m): ModelLine => {
    const key = modelKey(m.line_id, m.process_code, m.model_code);
    const edit = draft.edits.get(key);
    return {
      key, line: m.line_id, process: m.process_code, model: m.model_code, isPlanned: edit ?? m.is_planned, stored: m,
      isNew: false, changed: edit !== undefined, deleted: draft.deleted.has(key),
    };
  });
  return [...added, ...stored];
}

export const changeCount = (draft: ModelsDraft): number => draft.edits.size + draft.added.size + draft.deleted.size;

/** What is wrong with the new rows, by key: a blank field, a process the line does not run, a row twice. */
export function modelProblems(lines: readonly ModelLine[], lineInfo: ReadonlyMap<string, LineConfig>): Map<string, ModelProblem> {
  const out = new Map<string, ModelProblem>();
  const taken = new Map<string, number>();
  const id = (l: ModelLine) => modelKey(l.line, l.process, l.model.trim());
  for (const l of lines) if (!l.deleted) taken.set(id(l), (taken.get(id(l)) ?? 0) + 1);
  for (const l of lines.filter((x) => x.isNew)) {
    if (!l.line || !l.process || !l.model.trim()) out.set(l.key, 'REQUIRED');
    else if (!lineInfo.get(l.line)?.processes.includes(l.process)) out.set(l.key, 'NOT_ON_LINE');
    else if ((taken.get(id(l)) ?? 0) > 1) out.set(l.key, 'DUPLICATE');
  }
  return out;
}

/** The batch to send: new rows and changed flags, then the stored rows deleted. */
export function toBatch(lines: readonly ModelLine[]): { upserts: ApiProductionModelIn[]; deletes: string[] } {
  const upserts = lines
    .filter((l) => !l.deleted && l.changed)
    .map((l) => ({ line_id: l.line, process_code: l.process, model_code: l.model.trim(), is_planned: l.isPlanned }));
  return { upserts, deletes: lines.filter((l) => l.deleted && !l.isNew).map((l) => l.key) };
}

export const MODEL_CHIPS = ['all', 'planned', 'notPlanned'] as const;
export type ModelChip = (typeof MODEL_CHIPS)[number];

export const matchesChip = (l: ModelLine, chip: ModelChip): boolean =>
  chip === 'all' || (chip === 'planned') === l.isPlanned;

/** A row of a line the team works on, for the process picked ('' is any); new rows always. */
export const matchesScope = (l: ModelLine, scope: Scope, lineInfo: ReadonlyMap<string, LineConfig>): boolean =>
  l.isNew || ((!scope.team || !!lineInfo.get(l.line)?.teams?.includes(scope.team)) && (!scope.process || l.process === scope.process));

export function matchesFind(l: ModelLine, find: string, processName: (code: string) => string): boolean {
  const q = find.trim().toLowerCase();
  return !q || [l.line, l.process, processName(l.process), l.model].some((v) => v.toLowerCase().includes(q));
}

export function chipCounts(lines: readonly ModelLine[]): Record<ModelChip, number> {
  const out = { all: 0, planned: 0, notPlanned: 0 };
  for (const l of lines) for (const c of MODEL_CHIPS) if (matchesChip(l, c)) out[c] += 1;
  return out;
}
