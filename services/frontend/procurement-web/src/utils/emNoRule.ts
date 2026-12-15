import type { EmNoRecord } from '../types';

/**
 * Layout of the EM No (14 characters). procurement-api reads factory, shop, group line, floor and
 * line from it the same way and refuses a code that does not follow it (EM_NO_FORMAT,
 * EM_NO_LINE_CODE); the web decodes it to show the values while typing.
 *
 *   H W  B  M T L  2  1  E C  0 1  0 1
 *   ─┬─  ┬  ──┬──  ┬  ┬  ─┬─  ─┬─  ─┬─
 *    │   │    │    │  │   │    │    └ 13-14 assembly
 *    │   │    │    │  │   │    └ 11-12 unit
 *    │   │    │    │  │   └ 9-10 machine code
 *    │   │    │    │  └ 8 line number in hex (1-F)
 *    │   │    │    └ 7 floor
 *    │   │    └ 4-6 group line (MTL, LTL, BND, DBN, ...)
 *    │   └ 3 shop
 *    └ 1-2 factory
 *
 * Line = "#" + floor + line number as two decimal digits: HWBMTL21.. -> #201, ..2A.. -> #210,
 * ..63.. -> #603.
 */
export interface EmNoParts {
  factory: string;
  shop: string;
  groupLine: string;
  floor: string;
  /** Characters 7-8 as written. */
  lineCode: string;
  /** Line id as used in Settings > Lines, e.g. "#210". */
  line: string;
  machineCode: string;
  unitCode: string;
  assemblyCode: string;
}

/** Why a code does not follow the layout; the server answers with the same codes. */
export type EmNoRuleError = 'EM_NO_FORMAT' | 'EM_NO_LINE_CODE';

const RULE = /^([A-Z]{2})([A-Z0-9])([A-Z]{3})([0-9])([A-Z0-9])([A-Z0-9]{2})([A-Z0-9]{2})([A-Z0-9]{2})$/;
const HEX = /^[1-9A-F]$/;

/** The rule error of an EM No, or null when it follows the layout. */
export function emNoRuleError(emNo: string): EmNoRuleError | null {
  const m = RULE.exec(emNo.trim().toUpperCase());
  if (!m) return 'EM_NO_FORMAT';
  return HEX.test(m[5]) ? null : 'EM_NO_LINE_CODE';
}

/** Split an EM No by the rule; null when it does not follow it. */
export function decodeEmNo(emNo: string): EmNoParts | null {
  const m = RULE.exec(emNo.trim().toUpperCase());
  if (!m || !HEX.test(m[5])) return null;
  const [, factory, shop, groupLine, floor, hex, machineCode, unitCode, assemblyCode] = m;
  return {
    factory,
    shop,
    groupLine,
    floor,
    lineCode: `${floor}${hex}`,
    line: `#${floor}${String(parseInt(hex, 16)).padStart(2, '0')}`,
    machineCode,
    unitCode,
    assemblyCode,
  };
}

/** Line of an EM No by the rule, or undefined. */
export const lineFromEmNo = (emNo: string) => decodeEmNo(emNo)?.line;

export interface EmNoRuleAnalysis {
  total: number;
  /** Follow the rule. */
  decoded: number;
  /** Do not follow the rule. */
  undecodable: string[];
  /** Lines the rule gives that are not in Settings > Lines. */
  unknownLines: string[];
  /** What each machine code stands for in the data. */
  machineCodes: { code: string; count: number; machines: string[]; processes: string[] }[];
  groups: { group: string; count: number; processes: string[] }[];
}

/** Check the EM No master against the rule: how many codes follow it, which lines are missing. */
export function analyzeEmNos(records: readonly Pick<EmNoRecord, 'emNo' | 'process' | 'machine'>[], knownLines: readonly string[]): EmNoRuleAnalysis {
  const undecodable: string[] = [];
  const unknown = new Set<string>();
  const machines = new Map<string, { count: number; machines: Set<string>; processes: Set<string> }>();
  const groups = new Map<string, { count: number; processes: Set<string> }>();
  let decoded = 0;
  const known = new Set(knownLines);
  for (const r of records) {
    const parts = decodeEmNo(r.emNo);
    if (!parts) {
      undecodable.push(r.emNo);
      continue;
    }
    decoded += 1;
    if (!known.has(parts.line)) unknown.add(parts.line);
    const m = machines.get(parts.machineCode) ?? { count: 0, machines: new Set(), processes: new Set() };
    m.count += 1;
    if (r.machine) m.machines.add(r.machine);
    if (r.process) m.processes.add(r.process);
    machines.set(parts.machineCode, m);
    const g = groups.get(parts.groupLine) ?? { count: 0, processes: new Set() };
    g.count += 1;
    if (r.process) g.processes.add(r.process);
    groups.set(parts.groupLine, g);
  }
  return {
    total: records.length,
    decoded,
    undecodable,
    unknownLines: [...unknown].sort(),
    machineCodes: [...machines.entries()]
      .map(([code, v]) => ({ code, count: v.count, machines: [...v.machines].sort(), processes: [...v.processes].sort() }))
      .sort((a, b) => b.count - a.count),
    groups: [...groups.entries()].map(([group, v]) => ({ group, count: v.count, processes: [...v.processes].sort() })).sort((a, b) => b.count - a.count),
  };
}
