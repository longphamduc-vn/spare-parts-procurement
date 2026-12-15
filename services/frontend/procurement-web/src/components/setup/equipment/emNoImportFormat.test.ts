import { describe, expect, it } from 'vitest';
import type { ProcessConfig } from '../../../types/masterData';
import type { TeamConfig } from '../../../types/personnel';
import { emNoTemplate } from './emNoImportFormat';

const processes = [{ code: 'OLD', name: 'Old', sortOrder: 1, active: false }, { code: 'DB', name: 'Die bond', sortOrder: 2, active: true }] as ProcessConfig[];
const teams = [{ id: 'T1', name: 'Bonding Team' }] as TeamConfig[];

describe('EM No template', () => {
  it('gives an example with a process and a team the user has', () => {
    const [, example] = emNoTemplate({ processes, teams });
    expect(example).toEqual(expect.arrayContaining(['Die bond', 'Bonding Team']));
  });

  it('has only the typed columns: what the code says is worked out on save', () => {
    const [header] = emNoTemplate({ processes: [], teams: [] });
    for (const derived of ['factory', 'shop', 'zone', 'group_line', 'floor', 'line']) expect(header).not.toContain(derived);
    expect(header.slice(0, 2)).toEqual(['em_no', 'process']);
  });
});
