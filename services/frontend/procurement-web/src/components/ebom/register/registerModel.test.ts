import { describe, expect, it } from 'vitest';
import { EMPTY_DRAFT, shownRows } from './registerDraft';
import { childrenOf, holders, matchesSearch, missingOf, reqTypesAround, similarOf, suggestionsFor } from './registerModel';
import { sampleProcess } from './testData';

const data = sampleProcess();
const infos = new Map(data.items.map((i) => [i.item, i] as const));
const byCode = (code: string) => data.targets.find((t) => t.code === code)!;

describe('registerModel', () => {
  it('builds the tree: units under a machine, assemblies under a unit', () => {
    expect(childrenOf(data.targets, 'MCH0000001').map((t) => t.code)).toEqual(['MCH0000001U1']);
    expect(childrenOf(data.targets, 'MCH0000001U1').map((t) => t.code)).toEqual(['MCH0000001U1A1', 'MCH0000001U1A2']);
  });

  it('finds the same assembly on the other line as similar', () => {
    expect(similarOf(data.targets, byCode('MCH0000001U1A1')).map((t) => t.code)).toEqual(['MCH0000002U1A1']);
  });

  it('suggests what similar targets hold, counting substitute codes as one', () => {
    const rows = shownRows(data, EMPTY_DRAFT);
    const similar = similarOf(data.targets, byCode('MCH0000001U1A2'));
    expect(suggestionsFor(rows, infos, 'MCH0000001U1A2', similar)).toEqual([]);
    const twin = [byCode('MCH0000002U1A1')];
    expect(suggestionsFor(rows, infos, 'MCH0000001U1A2', twin)).toEqual([{ item: 'C1', holders: 1, qty: 2 }]);
    expect(holders(rows, infos, 'C2', twin)).toBe(1);
  });

  it('lists the required types around a target and the missing ones of a machine', () => {
    expect(reqTypesAround(data, 'MCH0000001U1A1').map((r) => r.type.name)).toEqual(['Bearing']);
    expect(reqTypesAround(data, 'MCH0000002U1A1')).toEqual([]);
    expect(missingOf(data, 'MCH0000001')).toEqual(['Bearing']);
  });

  it('searches names, codes and the codes of the rows under a target', () => {
    const rows = shownRows(data, EMPTY_DRAFT);
    expect(matchesSearch(byCode('MCH0000001'), 'roller', rows)).toBe(false);
    expect(matchesSearch(byCode('MCH0000001U1A1'), 'roller', rows)).toBe(true);
    expect(matchesSearch(byCode('MCH0000001'), 'c1', rows)).toBe(true);
  });
});
