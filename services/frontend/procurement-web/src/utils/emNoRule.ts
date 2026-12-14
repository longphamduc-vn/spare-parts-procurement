import type { EmNoRecord } from '../types';

/**
 * Line rule of the EM No (14 characters), from the EM No master sheet and the
 * EMS issue history (WO descriptions name the line):
 *
 *   F A  B  M T L  2 1  1 0  1 1  0 1
 *   ─┬─  ┬  ──┬──  ─┬─  ─┬─  ─┬─  ─┬─
 *    │   │    │     │    │    │    └ 13-14 assembly
 *    │   │    │     │    │    └ 11-12 unit
 *    │   │    │     │    └ 9-10 machine code (10 CLEAN, 20 ATTACHER, DS BONDER A, ...)
 *    │   │    │     └ 7-8 line: line group + line number in hex ("21" #201, "2A" #210, "63" #603)
 *    │   │    └ 4-6 equipment group (MTL, LTL, BND, DBN, ...)
 *    │   └ 3 shop
 *    └ 1-2 factory
 *
 * Examples: FABBND27.. -> Line #207, FABLTL28.. -> Line #208, FABDBN2A.. -> Line #210,
 * FABMTL63DS.. -> Line #603 (FOF bonder).
 */
export interface EmNoParts {
  factory: string;
  shop: string;
  group: string;
  /** Characters 7-8 as written. */
  lineCode: string;
  /** Line id as used in Settings > Lines, e.g. "Line #210". */
  line: string;
  /** Line number digit in hex (the record's lineHex). */
  lineHex: string;
  machineCode: string;
  unitCode: string;
  assemblyCode: string;
}

const RULE = /^([A-Z]{2})([A-Z0-9])([A-Z]{3})([0-9])([0-9A-F])([A-Z0-9]{2})([A-Z0-9]{2})([A-Z0-9]{2})$/;

/** Split an EM No by the rule; null when it does not follow it. */
export function decodeEmNo(emNo: string): EmNoParts | null {
  const m = RULE.exec(emNo.trim().toUpperCase());
  if (!m) return null;
  const [, factory, shop, group, lineGroup, hex, machineCode, unitCode, assemblyCode] = m;
  const number = parseInt(hex, 16);
  if (number === 0) return null;
  return {
    factory,
    shop,
    group,
    lineCode: `${lineGroup}${hex}`,
    line: `Line #${lineGroup}${String(number).padStart(2, '0')}`,
    lineHex: hex,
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
  /** Line by the rule equals the recorded line. */
  matching: number;
  /** Line by the rule differs from the recorded line. */
  mismatches: { emNo: string; recorded: string; byRule: string }[];
  /** Do not follow the rule. */
  undecodable: string[];
  /** Lines the rule gives that are not in Settings > Lines. */
  unknownLines: string[];
  /** What each machine code stands for in the data. */
  machineCodes: { code: string; count: number; machines: string[]; processes: string[] }[];
  groups: { group: string; count: number; processes: string[] }[];
}

/** Check the rule against the EM No master: how many follow it and where the line disagrees. */
export function analyzeEmNos(records: readonly Pick<EmNoRecord, 'emNo' | 'line' | 'process' | 'machine'>[], knownLines: readonly string[]): EmNoRuleAnalysis {
  const mismatches: EmNoRuleAnalysis['mismatches'] = [];
  const undecodable: string[] = [];
  const unknown = new Set<string>();
  const machines = new Map<string, { count: number; machines: Set<string>; processes: Set<string> }>();
  const groups = new Map<string, { count: number; processes: Set<string> }>();
  let decoded = 0;
  let matching = 0;
  const known = new Set(knownLines);
  for (const r of records) {
    const parts = decodeEmNo(r.emNo);
    if (!parts) {
      undecodable.push(r.emNo);
      continue;
    }
    decoded += 1;
    if (parts.line === r.line) matching += 1;
    else mismatches.push({ emNo: r.emNo, recorded: r.line, byRule: parts.line });
    if (!known.has(parts.line)) unknown.add(parts.line);
    const m = machines.get(parts.machineCode) ?? { count: 0, machines: new Set(), processes: new Set() };
    m.count += 1;
    if (r.machine) m.machines.add(r.machine);
    if (r.process) m.processes.add(r.process);
    machines.set(parts.machineCode, m);
    const g = groups.get(parts.group) ?? { count: 0, processes: new Set() };
    g.count += 1;
    if (r.process) g.processes.add(r.process);
    groups.set(parts.group, g);
  }
  return {
    total: records.length,
    decoded,
    matching,
    mismatches,
    undecodable,
    unknownLines: [...unknown].sort(),
    machineCodes: [...machines.entries()]
      .map(([code, v]) => ({ code, count: v.count, machines: [...v.machines].sort(), processes: [...v.processes].sort() }))
      .sort((a, b) => b.count - a.count),
    groups: [...groups.entries()].map(([group, v]) => ({ group, count: v.count, processes: [...v.processes].sort() })).sort((a, b) => b.count - a.count),
  };
}
