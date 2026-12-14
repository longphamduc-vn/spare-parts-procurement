import { describe, expect, it } from 'vitest';
import {
  SAMPLE_EM_NOS,
  SAMPLE_LINES,
  SAMPLE_PARTS,
  SAMPLE_PERSONNEL,
  SAMPLE_TEAMS,
  SAMPLE_UNITS,
} from './sampleData';
import { INITIAL_EM_NO_RECORDS } from './emNoMasterData';
import type { ReplenishmentRule, RequisitionItem, SubstituteGroup } from '../../types';
import type { EquipmentCriticality, EquipmentStatus } from '../../types/equipment';
import fixture from '../fixtures/requisitions.json';
import replenishment from '../fixtures/replenishment.json';

/** Test requisitions: hand-written ones (req-00x), then the generated sample set (req-s-xxx). */
const REQUISITIONS = fixture as RequisitionItem[];
const SAMPLE_REQUISITIONS = REQUISITIONS.filter((r) => r.id.startsWith('req-s-'));
/** Test replenishment data (the app keeps it on procurement-api). */
const SAMPLE_RULES = replenishment.rules as ReplenishmentRule[];
const SAMPLE_GROUPS = replenishment.groups as SubstituteGroup[];
const SAMPLE_LEAD_TIMES: Record<string, number> = replenishment.leadTimes;
const SAMPLE_CUSTOM_NAMES: Record<string, string> = replenishment.customNames;
import { DEFAULT_PROCESSES, EM_NO_PATTERN, MasterData, indexEmNos, linkIssues, masterIntegrity } from '../../utils/masterData';
import { ruleConflicts } from '../../utils/replenishment';
import { findGroupConflicts } from '../../utils/substitutes';
import { lookupQCode } from '../../data/nexacroItems';

const master: MasterData = { processes: DEFAULT_PROCESSES, lines: SAMPLE_LINES, teams: SAMPLE_TEAMS, emNos: SAMPLE_EM_NOS };
const index = indexEmNos(SAMPLE_EM_NOS);

describe('sample data', () => {
  it('has no broken links between processes, lines, teams and EM Nos', () => {
    expect(masterIntegrity(master)).toEqual([]);
    expect(SAMPLE_EM_NOS.every((r) => EM_NO_PATTERN.test(r.emNo))).toBe(true);
  });

  it('covers every line and process the line runs with EM Nos', () => {
    for (const line of SAMPLE_LINES) {
      for (const p of line.processes) {
        expect(SAMPLE_EM_NOS.some((r) => r.line === line.id && r.process === p), `${line.id} ${p}`).toBe(true);
      }
    }
  });

  it('has EM Nos in every status and criticality, with edge cases', () => {
    const statuses: EquipmentStatus[] = ['ACTIVE', 'MAINTENANCE_REQUIRED', 'DOWN_ALERT', 'STANDBY'];
    const levels: EquipmentCriticality[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'STANDARD'];
    for (const s of statuses) expect(INITIAL_EM_NO_RECORDS.some((r) => r.status === s), s).toBe(true);
    for (const c of levels) expect(INITIAL_EM_NO_RECORDS.some((r) => r.criticality === c), c).toBe(true);
    expect(INITIAL_EM_NO_RECORDS.some((r) => r.maker === undefined && r.associatedQCodes === undefined)).toBe(true);
    expect(INITIAL_EM_NO_RECORDS.some((r) => r.element.length > 100)).toBe(true);
    expect(SAMPLE_EM_NOS).toEqual(expect.arrayContaining(INITIAL_EM_NO_RECORDS));
  });

  it('puts every team to use and every person in a configured team', () => {
    const names = new Set(SAMPLE_TEAMS.map((t) => t.name));
    expect(SAMPLE_PERSONNEL.every((p) => names.has(p.team))).toBe(true);
    for (const t of SAMPLE_TEAMS) {
      expect(SAMPLE_PERSONNEL.some((p) => p.team === t.name), t.name).toBe(true);
      expect(SAMPLE_PERSONNEL.some((p) => p.employeeId === t.leadEmployeeId && p.team === t.name), `lead of ${t.name}`).toBe(true);
    }
  });

  it('has test rules that follow the team links and do not conflict', () => {
    expect(SAMPLE_RULES.length).toBeGreaterThan(10);
    for (const r of SAMPLE_RULES) {
      expect(lookupQCode(r.itemCode), r.itemCode).not.toBeNull();
      expect(linkIssues({ team: r.team, processStep: r.processStep, emNo: r.emNo }, master, index), r.id).toEqual([]);
      expect(ruleConflicts(r, SAMPLE_RULES), r.id).toEqual([]);
    }
    // One code bought by several teams, with pooled minimums.
    const codes = SAMPLE_RULES.map((r) => r.itemCode);
    expect(new Set(codes).size).toBeLessThan(codes.length);
    expect(SAMPLE_RULES.filter((r) => r.minStockMode === 'POOLED')).toHaveLength(2);
  });

  it('has test requisitions in every status that follow the links', () => {
    const statuses = new Set(SAMPLE_REQUISITIONS.map((r) => r.status));
    expect([...statuses].sort()).toEqual(['APPROVED', 'FEEDBACK_PENDING', 'FULFILLED', 'ORDERED', 'REJECTED', 'SUBMITTED', 'UNDER_REVIEW', 'WITHDRAWN']);
    expect(new Set(SAMPLE_REQUISITIONS.map((r) => r.code)).size).toBe(SAMPLE_REQUISITIONS.length);
    for (const r of SAMPLE_REQUISITIONS) {
      expect(linkIssues({ team: r.team, processStep: r.processStep, lines: r.machineLines, emNo: r.ebomEmNo }, master, index), r.code).toEqual([]);
      expect(r.usageStart && r.usageEnd && r.usageStart <= r.usageEnd).toBe(true);
    }
    expect(SAMPLE_REQUISITIONS.some((r) => r.eta && r.usageStart && r.eta > r.usageStart)).toBe(true);
  });

  it('has requisitions in each of the 12 months, received ones with the leader approval in their month', () => {
    const months = new Set(SAMPLE_REQUISITIONS.map((r) => r.createdAt.slice(0, 7)));
    for (let m = 0; m < 12; m++) expect(months.has(new Date(Date.UTC(2025, 11 + m, 1)).toISOString().slice(0, 7))).toBe(true);
    for (const r of SAMPLE_REQUISITIONS.filter((x) => x.status === 'FULFILLED' && x.createdAt < '2026-10'))
      expect(r.leaderDecision?.at.slice(0, 7), r.code).toBe(r.createdAt.slice(0, 7));
  });

  it('has hand-written test requisitions on an EM No of their line and process', () => {
    const written = REQUISITIONS.filter((r) => !r.id.startsWith('req-s-'));
    expect(written.length).toBeGreaterThan(0);
    for (const r of written.filter((x) => x.ebomEmNo && x.machineLine)) {
      expect(r.team, r.code).toBeTruthy();
      expect(linkIssues({ processStep: r.processStep, lines: [r.machineLine!], emNo: r.ebomEmNo }, master, index), r.code).toEqual([]);
    }
  });

  it('has valid test substitute groups, lead times and names', () => {
    expect(SAMPLE_GROUPS.length).toBeGreaterThan(0);
    for (const g of SAMPLE_GROUPS) expect(findGroupConflicts(g.codes, SAMPLE_GROUPS, g.id), g.name).toEqual([]);
    expect(SAMPLE_GROUPS.every((g) => g.codes.includes(g.primaryCode) && g.codes.every((c) => lookupQCode(c)))).toBe(true);
    expect(Object.values(SAMPLE_LEAD_TIMES).every((d) => d > 0)).toBe(true);
    expect(Object.keys(SAMPLE_CUSTOM_NAMES).length).toBeGreaterThan(5);
  });

  it('links sample parts and units to valid teams, processes and parts', () => {
    const teamIds = new Set(SAMPLE_TEAMS.map((t) => t.id));
    const procCodes = new Set(DEFAULT_PROCESSES.map((p) => p.code));
    const partCodes = new Set(SAMPLE_PARTS.map((p) => p.code));
    for (const p of SAMPLE_PARTS) {
      expect(!p.team || teamIds.has(p.team), p.code).toBe(true);
      expect(p.processes.every((c) => procCodes.has(c)), p.code).toBe(true);
    }
    for (const u of SAMPLE_UNITS) {
      expect(partCodes.has(u.part), u.code).toBe(true);
    }
  });
});
