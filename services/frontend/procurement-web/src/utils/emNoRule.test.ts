import { describe, expect, it } from 'vitest';
import { analyzeEmNos, decodeEmNo, emNoRuleError, lineFromEmNo } from './emNoRule';

describe('EM No rule', () => {
  it('reads factory, shop, group line, floor and line from the code', () => {
    expect(decodeEmNo('HWBMTL21EC0101')).toEqual({
      factory: 'HW', shop: 'B', groupLine: 'MTL', floor: '2', lineCode: '21', line: '#201', machineCode: 'EC', unitCode: '01', assemblyCode: '01',
    });
    // Character 8 is the line number in hex, written with two decimal digits.
    expect(lineFromEmNo('FABBND27HL0201')).toBe('#207');
    expect(lineFromEmNo('hwbdbn2aaf0109')).toBe('#210');
    expect(lineFromEmNo('FABMTL63DS0101')).toBe('#603');
    expect(lineFromEmNo('FABMTL2F101101')).toBe('#215');
  });

  it('does not guess for codes outside the layout, with the error the server gives', () => {
    expect(decodeEmNo('FABMTL20101101')).toBeNull();
    expect(emNoRuleError('FABMTL20101101')).toBe('EM_NO_LINE_CODE'); // line number 0
    expect(emNoRuleError('FABMTL2G101101')).toBe('EM_NO_LINE_CODE'); // not hex
    expect(emNoRuleError('FABMTLX1101101')).toBe('EM_NO_FORMAT'); // floor not a digit
    expect(emNoRuleError('F1BMTL2110')).toBe('EM_NO_FORMAT');
    expect(emNoRuleError('FAPOL604010101')).toBe('EM_NO_FORMAT'); // older sample layout
    expect(emNoRuleError(' hwbmtl21ec0101 ')).toBeNull();
  });

  it('checks the master data against the rule', () => {
    const a = analyzeEmNos(
      [
        { emNo: 'FABMTL21101101', process: 'PA', machine: 'CLEAN' },
        { emNo: 'FABMTL21DS0101', process: 'PB', machine: 'BONDER A' },
        { emNo: 'FABMTL22101101', process: 'PA', machine: 'CLEAN' },
        { emNo: 'FABMTL2B101101', process: 'PA', machine: 'CLEAN' },
        { emNo: 'OLD-CODE', process: 'PA', machine: 'CLEAN' },
      ],
      ['#201', '#202'],
    );
    expect(a).toMatchObject({ total: 5, decoded: 4, undecodable: ['OLD-CODE'], unknownLines: ['#211'] });
    expect(a.machineCodes[0]).toEqual({ code: '10', count: 3, machines: ['CLEAN'], processes: ['PA'] });
    expect(a.groups).toEqual([{ group: 'MTL', count: 4, processes: ['PA', 'PB'] }]);
  });
});
