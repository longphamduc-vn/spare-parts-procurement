import { describe, expect, it } from 'vitest';
import type { OrgLevel, OrgNodeOut } from '../../../services/orgApi';
import {
  budgetChoices, changeCount, childLevel, draftFromServer, effectiveBudget, exportRows, localErrors, processChoices, shownProcesses, toBatch, treeLines,
  withEmsRows,
  type Draft, type DraftNode,
} from './orgDraft';

const node = (code: string, level: OrgLevel, parent: string | null, extra: Partial<OrgNodeOut> = {}): OrgNodeOut => ({
  code, level, parent_code: parent, ems_code: null, ems_name: '', budget_code: null, is_active: true, note: '',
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
    expect(processChoices(draft.nodes, 'U1', ['X'])).toEqual(['PB', 'PA']);
    expect(processChoices(draft.nodes, 'P1', ['X'])).toEqual(['PB', 'PA', 'PC']);
    expect(processChoices(draft.nodes, 'T1', ['X'])).toEqual(['X']);
  });

  it('spends the first budget up the tree, else the team', () => {
    expect(effectiveBudget(draft.nodes, 'U1')).toBe('D1');
    expect(effectiveBudget(draft.nodes, 'P1')).toBe('T1');
  });

  it('offers the node, the nodes above it, then the other teams of its plant', () => {
    const wider = draftFromServer([
      ...TREE,
      node('T2', 'TEAM', 'D1'),
      node('D2', 'DEPARTMENT', '20001'),
      node('T3', 'TEAM', 'D2'),
      node('20002', 'PLANT', null),
      node('D9', 'DEPARTMENT', '20002'),
      node('T9', 'TEAM', 'D9'),
    ]);
    expect(budgetChoices(wider.nodes, 'P1').map((n) => n.code)).toEqual(['P1', 'T1', 'D1', '20001', 'T2', 'T3']);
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
      key: 'new:1', code: 'P2', level: 'PART', parentKey: 'T1', emsCode: '', emsName: '', budgetKey: 'new:1', isActive: true, note: '',
      ownProcesses: ['PC'], updatedBy: '', updatedAt: null, isNew: true,
    };
    const withNew: Draft = { ...draft, nodes: new Map(draft.nodes).set('new:1', added), deleted: new Set(['U1']) };
    const { upserts, deletes } = toBatch(withNew);
    expect(upserts).toEqual([
      { code: 'P2', level: 'PART', parent_code: 'T1', ems_code: null, ems_name: '', budget_code: 'P2', is_active: true, note: '', processes: ['PC'] },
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

describe('orgDraft from EMS and export', () => {
  const draft = draftFromServer(TREE);
  const keyFor = (code: string) => `k:${code}`;

  it('adds EMS rows at their level and parent, top level first, and skips codes already in the tree', () => {
    const next = withEmsRows(draft, [
      { code: 'U2', name: 'Unit two', level: 'UNIT', parentCode: 'P2', processes: ['PA'] },
      { code: 'P2', name: 'Part two', level: 'PART', parentCode: 'T1', processes: ['PA', 'PB'] },
      { code: 'P1', name: '', level: 'PART', parentCode: 'T1', processes: [] },
    ], keyFor);
    expect(next.nodes.get('k:P2')).toMatchObject({ level: 'PART', parentKey: 'T1', emsName: 'Part two', ownProcesses: ['PA', 'PB'], isNew: true });
    expect(next.nodes.get('k:U2')).toMatchObject({ level: 'UNIT', parentKey: 'k:P2', ownProcesses: ['PA'] });
    expect(next.nodes.has('k:P1')).toBe(false);
  });

  it('exports every node in tree order with what it inherits', () => {
    const rows = exportRows({ ...draft, deleted: new Set(['U1']) });
    expect(rows.map((r) => r.code)).toEqual(['20001', 'D1', 'T1', 'P1']);
    expect(rows[3]).toMatchObject({
      level: 'PART', parent: 'T1', department: 'D1', team: 'T1', budget: '', effectiveBudget: 'T1', processes: 'PB, PA', active: 'Y', updatedBy: 'x',
    });
  });
});
