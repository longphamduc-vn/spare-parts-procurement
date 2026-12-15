import { describe, expect, it } from 'vitest';
import { processCodeFor } from './processCode';

describe('processCodeFor', () => {
  it('makes a code from the name, without accents or spaces', () => {
    expect(processCodeFor('Đóng gói', new Set())).toBe('DONGGOI');
    expect(processCodeFor('Die bond / wire', new Set())).toBe('DIEBONDW');
  });

  it('adds a number when the code is taken, and stands in for a name with no letters', () => {
    expect(processCodeFor('Bond', new Set(['BOND', 'BOND2']))).toBe('BOND3');
    expect(processCodeFor('공정', new Set())).toBe('P');
  });
});
