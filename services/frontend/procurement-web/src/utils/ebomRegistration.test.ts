import { describe, expect, it } from 'vitest';
import type { PartCode, PartsData, SubstituteGroupFull } from '../types/ebom';
import { ebomRegistered } from './ebomRegistration';

const code = (item: string, processes: string[], group: string | null = null) =>
  ({ item, processes, substitute_group_id: group }) as PartCode;
const group = (id: string, codes: string[]) => ({ id, codes, primary: codes[0] }) as SubstituteGroupFull;

describe('ebomRegistered', () => {
  const data: PartsData = {
    codes: [code('QC-S0001', ['PA'], 'g1'), code('QC-S0003', ['PB'])],
    substitute_groups: [group('g1', ['QC-S0001', 'QC-S0002'])],
    models: [],
  };
  const registered = ebomRegistered(data);

  it('knows the processes a code is registered in', () => {
    expect(registered('QC-S0003', 'PB')).toBe(true);
    expect(registered('QC-S0003', 'PA')).toBe(false);
    expect(registered('QC-S0009', 'PA')).toBe(false);
  });

  it('counts a substitute of a registered code as registered', () => {
    expect(registered('QC-S0002', 'PA')).toBe(true);
    expect(registered('QC-S0002', 'PB')).toBe(false);
  });

  it('answers unknown before the data has loaded', () => {
    expect(ebomRegistered(null)('QC-S0001', 'PA')).toBeUndefined();
  });
});
