import { describe, expect, it } from 'vitest';
import { parseCodes } from './itemsApi';

describe('parseCodes', () => {
  it('splits pasted Q-codes, upper-cases and drops repeats', () => {
    expect(parseCodes(' qcac06726, QCAB07457;\nqcac06726\tQZ1 ')).toEqual(['QCAC06726', 'QCAB07457', 'QZ1']);
    expect(parseCodes('  \n ')).toEqual([]);
  });
});
