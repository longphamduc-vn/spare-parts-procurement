import { describe, expect, it } from 'vitest';
import { normalizeGroup, requestorText, usedGroups } from './reasonGroups';

describe('reason groups', () => {
  it('lists the groups in use, the most used first', () => {
    expect(usedGroups([{ reasonGroup: 'Wear part' }, {}, { reasonGroup: 'Breakdown' }, { reasonGroup: 'Breakdown' }])).toEqual(['Breakdown', 'Wear part']);
  });

  it('tidies a typed name and joins a group in use with the same name', () => {
    expect(normalizeGroup('  wear   PART ', ['Wear part'])).toBe('Wear part');
    expect(normalizeGroup(' New  jig ', ['Wear part'])).toBe('New jig');
    expect(normalizeGroup('   ', [])).toBe('');
  });

  it('puts what the requestor wrote on one line', () => {
    expect(requestorText({ problemDescription: 'Cutter broke', currentSituation: 'Line stopped', urgent: true, urgentReason: 'No spare' })).toBe('Cutter broke · Line stopped · URGENT: No spare');
  });
});
