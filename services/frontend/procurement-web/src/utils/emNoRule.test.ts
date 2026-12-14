import { describe, expect, it } from 'vitest';
import { analyzeEmNos, decodeEmNo, lineFromEmNo } from './emNoRule';

describe('EM No line rule', () => {
  it('reads the line from characters 7-8: line group + line number in hex', () => {
    // Codes and lines as in the EMS issue history (the WO names the line).
    expect(lineFromEmNo('FABMTL21101101')).toBe('Line #201');
    expect(lineFromEmNo('FABBND27HL0201')).toBe('Line #207');
    expect(lineFromEmNo('FABLTL28BZ0103')).toBe('Line #208');
    expect(lineFromEmNo('fabdbn2aaf0109')).toBe('Line #210');
    expect(decodeEmNo('FABMTL63DS0101')).toMatchObject({
      factory: 'FA', shop: 'B', group: 'MTL', lineCode: '63', line: 'Line #603', lineHex: '3', machineCode: 'DS', unitCode: '01', assemblyCode: '01',
    });
  });

  it('does not guess for codes outside the layout', () => {
    expect(decodeEmNo('FABMTL20101101')).toBeNull(); // line number 0
    expect(decodeEmNo('FABMTLX1101101')).toBeNull();
    expect(decodeEmNo('F1BMTL2110')).toBeNull();
    expect(decodeEmNo('FAPOL604010101')).toBeNull(); // older sample layout, not a line code
  });

  it('checks the rule against the master data', () => {
    const a = analyzeEmNos(
      [
        { emNo: 'FABMTL21101101', line: 'Line #201', process: 'PA', machine: 'CLEAN' },
        { emNo: 'FABMTL21DS0101', line: 'Line #201', process: 'PB', machine: 'BONDER A' },
        { emNo: 'FABMTL22101101', line: 'Line #201', process: 'PA', machine: 'CLEAN' },
        { emNo: 'FABMTL2B101101', line: 'Line #211', process: 'PA', machine: 'CLEAN' },
        { emNo: 'OLD-CODE', line: 'Line #201', process: 'PA', machine: 'CLEAN' },
      ],
      ['Line #201', 'Line #202'],
    );
    expect(a).toMatchObject({ total: 5, decoded: 4, matching: 3, undecodable: ['OLD-CODE'], unknownLines: ['Line #211'] });
    expect(a.mismatches).toEqual([{ emNo: 'FABMTL22101101', recorded: 'Line #201', byRule: 'Line #202' }]);
    expect(a.machineCodes[0]).toEqual({ code: '10', count: 3, machines: ['CLEAN'], processes: ['PA'] });
    expect(a.groups).toEqual([{ group: 'MTL', count: 4, processes: ['PA', 'PB'] }]);
  });
});
