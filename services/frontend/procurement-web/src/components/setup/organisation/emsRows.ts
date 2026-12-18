/**
 * EMS search results sorted into levels the way the old Organisation did (`classifyDepartments`):
 * a team by its name, a part as a budget department or "… Part", the rest units below their budget
 * part. The rows stay editable in the search before they join the tree.
 */
import { ORG_LEVELS, type OrgLevel } from '../../../services/orgApi';
import type { EmsDepartment } from '../../../services/masterApi';
import { classifyDepartments } from '../../../utils/departments';
import type { DraftNode, EmsRow } from './orgDraft';

export type RowNote = 'IN_TREE' | 'DISABLED' | 'SAME_NAME' | 'BUDGET_PARENT';

export interface PickRow extends EmsRow {
  selected: boolean;
  note?: RowNote;
}

const LEVEL: Record<'team' | 'part' | 'unit', OrgLevel> = { team: 'TEAM', part: 'PART', unit: 'UNIT' };

function noteOf(remark: string | undefined): RowNote | undefined {
  if (!remark) return undefined;
  if (remark.startsWith('Parent')) return 'BUDGET_PARENT';
  if (remark.startsWith('Same name')) return 'SAME_NAME';
  return 'DISABLED';
}

/** The search results as rows to tick: enabled ones ticked, codes on the tree locked. */
export function classifyFound(found: readonly EmsDepartment[], catalog: readonly string[], inTree: ReadonlySet<string>): PickRow[] {
  return classifyDepartments([...found], [...catalog]).map((d) => {
    const there = inTree.has(d.code);
    return {
      code: d.code,
      name: d.department,
      level: LEVEL[d.level],
      parentCode: d.parent,
      processes: d.processes,
      selected: d.selected && !there,
      note: there ? 'IN_TREE' : noteOf(d.remark),
    };
  });
}

export const levelAbove = (level: OrgLevel): OrgLevel | undefined => ORG_LEVELS[ORG_LEVELS.indexOf(level) - 1];

/** Codes a row may belong to: nodes on the tree and other rows, one level up. */
export function parentOptions(level: OrgLevel, nodes: ReadonlyMap<string, DraftNode>, rows: readonly PickRow[]): string[] {
  const above = levelAbove(level);
  if (!above) return [];
  const onTree = [...nodes.values()].filter((n) => n.level === above && n.code).map((n) => n.code);
  const inSearch = rows.filter((r) => r.level === above).map((r) => r.code);
  return [...new Set([...onTree, ...inSearch])].sort();
}

/** A row's parent: its own, else the default node when that node sits one level up. */
export function parentOf(row: PickRow, fallback: DraftNode | undefined): string {
  if (row.parentCode || row.level === 'PLANT') return row.parentCode;
  return fallback && fallback.level === levelAbove(row.level) ? fallback.code : '';
}
