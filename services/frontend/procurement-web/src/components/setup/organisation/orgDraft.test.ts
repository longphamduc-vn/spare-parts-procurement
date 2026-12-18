import { describe, expect, it } from 'vitest';
import type { OrgLevel, OrgNodeOut } from '../../../services/orgApi';
import {
  changeCount, childLevel, draftFromServer, effectiveBudget, localErrors, processChoices, shownProcesses, toBatch, treeLines,
  type Draft, type DraftNode,
} from './orgDraft';

const node = (code: string, level: OrgLevel, parent: string | null, extra: Partial<OrgNodeOut> = {}): OrgNodeOut => ({
  code, level, parent_code: parent, ems_code: null, budget_code: null, is_active: true, note: '',
  processes: [], own_processes: [], team_code: '', dept_code: '', effective_budget_code: '', updated_by: 'x',
  created_at: null, updated_at: `stamp-${code}`, ...extra,
});

const TREE = [
  node('20001', 'PLANT', null),
  node('D1', 'DEPARTMENT', '20001'),
  node('T1', 'TEAM', 'D1', { own_processes: ['PB', 'PA', 'PC'] }),
  node('P1', 'PART', 'T1', { own_processes: ['PA', 'PB'] }),
  node('U1', 'UNIT', 'P1', { own_processes: ['PA'], budget_code: 'D1' }),
];

const edit = (d: Draft, key: string, patch: Partial<DraftNode>): Draft => {
  const nodes = new Map(d.nodes);
  nodes.set(key, { ...(nodes.get(key) as DraftNode), ...patch });
  return { ...d, nodes };
};

describe('orgDraft tree', () => {
  const draft = draftFromServer(TREE);

  it('goes one level down, nothing under a unit', () => {
    expect(childLevel(null)).toBe('PLANT');
    expect(childLevel('TEAM')).toBe('PART');
    expect(childLevel('UNIT')).toBeNull();
  });

  it('shows a part in its team order, and a department its teams', () => {
    expect(shownProcesses(draft.nodes, 'P1')).toEqual(['PB', 'PA']);
    expect(shownProcesses(draft.nodes, 'D1')).toEqual(['PB', 'PA', 'PC']);
    expect(processChoices(draft.nodes, 'U1', ['X'])).toEqual(['PB', 'PA', 'PC']);
    expect(processChoices(draft.nodes, 'T1', ['X'])).toEqual(['X']);
  });

  it('spends the first budget up the tree, else the team', () => {
    expect(effectiveBudget(draft.nodes, 'U1')).toBe('D1');
    expect(effectiveBudget(draft.nodes, 'P1')).toBe('T1');
  });

});

describe('orgDraft batch', () => {
  const draft = draftFromServer(TREE);

  it('sends only what changed, processes only when they changed', () => {
    expect(changeCount(draft)).toBe(0);
    const changed = edit(edit(draft, 'P1', { note: 'n' }), 'T1', { ownProcesses: ['PA', 'PB', 'PC'] });
    const { upserts, deletes } = toBatch(changed);
    expect(deletes).toEqual([]);
    expect(upserts.map((u) => [u.code, u.processes, u.updated_at])).toEqual([
      ['T1', ['PA', 'PB', 'PC'], 'stamp-T1'],
      ['P1', undefined, 'stamp-P1'],
    ]);
  });

  it('turns keys of new nodes into their codes', () => {
    const added: DraftNode = {
      key: 'new:1', code: 'P2', level: 'PART', parentKey: 'T1', emsCode: '', budgetKey: 'new:1', isActive: true, note: '',
      ownProcesses: ['PC'], updatedAt: null, isNew: true,
    };
    const withNew: Draft = { ...draft, nodes: new Map(draft.nodes).set('new:1', added), deleted: new Set(['U1']) };
    const { upserts, deletes } = toBatch(withNew);
    expect(upserts).toEqual([
      { code: 'P2', level: 'PART', parent_code: 'T1', ems_code: null, budget_code: 'P2', is_active: true, note: '', processes: ['PC'] },
    ]);
    expect(deletes).toEqual(['U1']);
    expect(changeCount(withNew)).toBe(2);
  });

  it('asks a new node for a code no other node has', () => {
    const blank: DraftNode = { ...(draft.nodes.get('U1') as DraftNode), key: 'new:2', code: '', isNew: true };
    expect(localErrors({ ...draft, nodes: new Map(draft.nodes).set('new:2', blank) }).get('new:2')).toBe('CODE_REQUIRED');
    expect(localErrors({ ...draft, nodes: new Map(draft.nodes).set('new:2', { ...blank, code: 'T1' }) }).get('new:2')).toBe('CODE_TAKEN');
  });

  it('lists the tree, folded nodes closed, a find keeping the nodes above a match', () => {
    expect(treeLines(draft.nodes, new Set(), '').map((l) => [l.node.code, l.depth])).toEqual([
      ['20001', 0], ['D1', 1], ['T1', 2], ['P1', 3], ['U1', 4],
    ]);
    expect(treeLines(draft.nodes, new Set(['T1']), '').map((l) => l.node.code)).toEqual(['20001', 'D1', 'T1']);
    const withNote = edit(draft, 'P1', { note: 'press line' });
    expect(treeLines(withNote.nodes, new Set(['T1']), 'press').map((l) => l.node.code)).toEqual(['20001', 'D1', 'T1', 'P1']);
  });
});
