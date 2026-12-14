import { describe, expect, it } from 'vitest';
import type { EmsDepartment } from '../services/masterApi';
import { budgetName, classifyDepartments, commonPrefix, shortDepartmentName } from './departments';

const dep = (code: string, name: string, budget = '', hr = 'Y'): EmsDepartment => ({
  department_code: code,
  name,
  department_id: `id${code}`,
  budget_code: budget,
  budget_name: '',
  enabled_flag: 'Y',
  hr_enabled_flag: hr,
});

const ROWS = [
  dep('1', 'ACME Tech PD/PA Part', '1'),
  dep('2', 'ACME Tech PE/PF Part', '2'),
  dep('3', 'ACME Tech L2 Unit A1', '1'),
  dep('4', 'ACME Tech PE/PF Unit A1'),
  dep('5', 'ACME Tech L2 Unit B1', '', 'N'),
  dep('6', 'ACME Tech L2 Unit B1', '1'),
];

describe('departments', () => {
  it('finds the shared leading words and shortens names', () => {
    expect(commonPrefix(ROWS.map((r) => r.name))).toBe('ACME Tech');
    expect(shortDepartmentName('ACME Tech PE/PF Part', 'ACME Tech')).toBe('PE/PF');
    expect(shortDepartmentName('ACME Tech PE/PF Unit A1', 'ACME Tech')).toBe('PE/PF A1');
  });

  it('sorts parts and units, links units to their part, guesses processes', () => {
    const out = classifyDepartments(ROWS, ['PE', 'PF', 'PB']);
    const by = Object.fromEntries(out.map((d) => [d.code, d]));
    expect(by['2']).toMatchObject({ level: 'part', shortName: 'PE/PF', processes: ['PE', 'PF'] });
    expect(by['3']).toMatchObject({ level: 'unit', shortName: 'L2 A1', parent: '1' }); // budget department
    expect(by['4'].parent).toBe('2'); // same leading name
    expect(by['6']).toMatchObject({ shortName: 'L2 B1', selected: true });
    expect(by['5']).toMatchObject({ shortName: 'L2 B1 (5)', selected: false });
  });

  it('adds a parent missing from the search from the budget department', () => {
    const unit = { ...dep('9', 'ACME Tech PE/PF Unit B1', '2'), budget_name: 'ORG.ACME Tech PE/PF Part' };
    expect(budgetName(unit.budget_name)).toBe('ACME Tech PE/PF Part');
    const out = classifyDepartments([unit], ['PE', 'PF']);
    expect(out.map((d) => [d.code, d.level, d.shortName, d.parent])).toEqual([
      ['9', 'unit', 'PE/PF B1', '2'],
      ['2', 'part', 'PE/PF', ''],
    ]);
  });

  it('finds the team and makes it the parent of the parts', () => {
    const out = classifyDepartments([dep('7', 'ACME Module Technology Team 2', '7'), ...ROWS.slice(0, 3)], ['PE', 'PF']);
    const by = Object.fromEntries(out.map((d) => [d.code, d]));
    expect(by['7']).toMatchObject({ level: 'team', shortName: 'ACME Module Technology Team 2', parent: '', processes: [] });
    expect(by['1']).toMatchObject({ level: 'part', shortName: 'PD/PA', parent: '7' });
    expect(by['2']).toMatchObject({ level: 'part', shortName: 'PE/PF', parent: '7' });
    expect(by['3']).toMatchObject({ level: 'unit', parent: '1' });
  });

  it('takes a section as a team (the top level)', () => {
    const out = classifyDepartments(
      [dep('62727', 'SITE-A Assembly Integrated Process Section', '62727'), dep('62015', 'SITE-A Assembly Production Section', '62015')],
      [],
    );
    expect(out.map((d) => [d.code, d.level, d.shortName])).toEqual([
      ['62727', 'team', 'SITE-A Assembly Integrated Process Section'],
      ['62015', 'team', 'SITE-A Assembly Production Section'],
    ]);
  });
});
