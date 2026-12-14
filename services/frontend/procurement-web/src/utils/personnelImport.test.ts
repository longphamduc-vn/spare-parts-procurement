import { describe, expect, it } from 'vitest';
import type { TeamConfig } from '../types/personnel';
import { ApiError } from '../services/procurementApi';
import { translator } from '../i18n/translate';
import {
  isProcessError, joinCodes, parsePersonnelRows, personnelErrorText, processesOf, splitCodes, withProcesses,
} from './personnelImport';

const team: TeamConfig = {
  id: 'T2', name: 'Tech Team 2', code: 'T2', leadName: '', leadEmployeeId: '', assignedProcesses: ['PE', 'PF'], assignedLines: [], location: '', active: true,
};
const ctx = { teams: [team], processes: ['PE', 'PF', 'PA'], existing: new Set(['VH000001']) };

describe('parsePersonnelRows', () => {
  it('reads valid rows (header skipped, quoted commas kept) and reports the others', () => {
    const text = [
      'Name\tEmployee no.\tTeam\tE-mail\tPhone\tTitle\tProcess\tRole',
      'Nguyễn, Văn A\tvh000002\ttech team 2\ta@corp.test\t0900\tEngineer\tpe\t',
      'B\tVH000003\tTech Team 2\t\t\t\tPF\tLEC',
      'C\t\tTech Team 2\t\t\t\tPE',
      'D\tVH000001\tTech Team 2\t\t\t\tPE',
      'E\tVH000004\tTeam 9\t\t\t\tPE',
      'F\tVH000005\tTech Team 2\t\t\t\tPA',
      'G\tVH000003\tTech Team 2\t\t\t\tPE',
      'H\tVH000006\tTech Team 2\t\t\t\tPE\tBOSS',
    ].join('\n');
    const res = parsePersonnelRows(text, ctx);
    expect(res.members.map((m) => [m.employeeId, m.name, m.team, m.process, m.role])).toEqual([
      ['VH000002', 'Nguyễn, Văn A', 'Tech Team 2', 'PE', 'ENGINEER'],
      ['VH000003', 'B', 'Tech Team 2', 'PF', 'LEC'],
    ]);
    expect(res.errors).toHaveLength(6);
    expect(res.errors[0]).toMatch(/^Line 4: employee number/);
    expect(res.errors[1]).toMatch(/already in the list/);
    expect(res.errors[2]).toMatch(/team "Team 9"/);
    expect(res.errors[3]).toMatch(/process "PA"/);
    expect(res.errors[4]).toMatch(/twice/);
    expect(res.errors[5]).toMatch(/role "BOSS"/);
  });

  it('reads a list of processes (may be empty) and the role TECHNICIAN', () => {
    const text = [
      'A\tVH000010\tTech Team 2\t\t\t\tpf, PE\t',
      'B\tVH000011\tTech Team 2\t\t\t\t\tTECHNICIAN',
      'C\tVH000012\tTech Team 2\t\t\t\tPE;PA',
    ].join('\n');
    const res = parsePersonnelRows(text, ctx);
    expect(res.members.map((m) => [m.employeeId, m.processes, m.process, m.role])).toEqual([
      ['VH000010', ['PF', 'PE'], 'PF', 'ENGINEER'],
      ['VH000011', [], '', 'TECHNICIAN'],
    ]);
    expect(res.errors).toEqual(['Line 3 (VH000012): process "PA" is not one of PE, PF']);
  });
});

describe('process lists', () => {
  it('splits and joins codes', () => {
    expect(splitCodes(' pe, PF;pe ')).toEqual(['PE', 'PF']);
    expect(splitCodes(['wb', 'PE'])).toEqual(['WB', 'PE']);
    expect(splitCodes(undefined)).toEqual([]);
    expect(joinCodes(['PE', 'PF'])).toBe('PE, PF');
  });

  it('keeps the current process only while it is in the list', () => {
    expect(withProcesses(['PE', 'PF'], 'PF')).toEqual({ processes: ['PE', 'PF'], process: 'PF' });
    expect(withProcesses(['PE'], 'PF')).toEqual({ processes: ['PE'], process: 'PE' });
    expect(withProcesses([], 'PF')).toEqual({ processes: [], process: '' });
  });

  it('counts the current process of an older record without a list', () => {
    expect(processesOf({ process: 'PE' })).toEqual(['PE']);
    expect(processesOf({ process: 'PE', processes: ['PE', 'PF'] })).toEqual(['PE', 'PF']);
    expect(processesOf({ process: '', processes: [] })).toEqual([]);
  });
});

describe('personnelErrorText', () => {
  const t = translator('en');

  it('translates the process checks of the server', () => {
    const outside = new ApiError(422, 'PROCESSES_NOT_IN_PART', 'Not a process of part P1: PA.');
    expect(isProcessError(outside)).toBe(true);
    expect(personnelErrorText(outside, t)).toBe("A process is not one of the person's part: Not a process of part P1: PA.");
    expect(personnelErrorText(new ApiError(422, 'PROCESS_NOT_IN_LIST', 'x'), t)).toBe("The current process must be one of the person's processes.");
    expect(personnelErrorText(new ApiError(422, 'PROCESS_NOT_IN_LIST', 'x'), translator('vi'))).toMatch(/^Công đoạn hiện tại/);
  });

  it('shows any other error as it came', () => {
    const other = new ApiError(403, 'FORBIDDEN', 'No.');
    expect(isProcessError(other)).toBe(false);
    expect(personnelErrorText(other, t)).toBe('No. (FORBIDDEN)');
    expect(personnelErrorText(new Error('boom'), t)).toBe('Error: boom');
  });
});
