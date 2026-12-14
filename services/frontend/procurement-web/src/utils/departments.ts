import type { EmsDepartment } from '../services/masterApi';

/** A department of the EMS list, ready to load as a part or a unit (EMS: Team > Part > Unit). */
export interface DepartmentRow {
  code: string;
  /** Full EMS name. */
  department: string;
  departmentId: string;
  level: 'team' | 'part' | 'unit';
  /** Suggested short name (editable before loading). */
  shortName: string;
  /** part: process codes guessed from the name; unit: none. */
  processes: string[];
  /** part: code of its team (the team found in the same search); unit: code of its part ('' when unknown). */
  parent: string;
  /** Picked by default: enabled in EMS and in HR, and its short name is not taken. */
  selected: boolean;
  /** Why it is not picked by default, if so. */
  remark?: string;
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

/** The words every name starts with (e.g. "SITE-A Assy Technology"), when there are 2+ names. */
export function commonPrefix(names: string[]): string {
  if (names.length < 2) return '';
  const lists = names.map(words);
  // Keep the word before "Part" / "Unit" (the area, e.g. "PE/PF"): never part of the prefix.
  const keep = (l: string[]) => {
    const i = l.findIndex((w) => /^(part|unit)$/i.test(w));
    return i > 0 ? i - 1 : l.length - 1;
  };
  const out: string[] = [];
  for (let i = 0; i < Math.min(...lists.map(keep)); i++) {
    const w = lists[0][i];
    if (lists.every((l) => l[i] === w)) out.push(w);
    else break;
  }
  return out.join(' ');
}

/** "<prefix> PE/PF Part" -> "PE/PF"; "<prefix> PE/PF Unit A1" -> "PE/PF A1". */
export function shortDepartmentName(name: string, prefix: string): string {
  let s = name.trim();
  if (prefix && s.startsWith(prefix + ' ')) s = s.slice(prefix.length + 1);
  s = s.replace(/\s+Part$/i, '').replace(/\bUnit\s+/i, '').replace(/\s+/g, ' ').trim();
  return s || name.trim();
}

const isPart = (name: string) => /\bPart$/i.test(name.trim());
/**
 * "Assembly Technology Team 2" or "SITE-A Assembly Production Section": the top level here, a TEAM
 * (EMS has no budget link from a part to its team or section).
 */
const isTeam = (name: string) => /\b(Team|Section)\b/i.test(name) && !isPart(name) && !/\bUnit\b/i.test(name);

/** "ORG.ACME Tech PE/PF Part" -> "ACME Tech PE/PF Part" (EMS puts the company before a dot). */
export const budgetName = (desc: string) => desc.trim().replace(/^[A-Z0-9_-]+\./, '');

/**
 * Sort the EMS departments into parts and units. The parent of a department is its budget
 * department (budgetDeptCode / budgetDeptDesc): a department that is its own budget department,
 * or the parent of another, is a part. A parent missing from the search is added from those
 * fields. Without a budget department: "… Part" is a part, and a unit goes to the part with the
 * same leading name ("PE/PF Unit A1" -> "PE/PF").
 */
export function classifyDepartments(input: EmsDepartment[], processCodes: string[]): DepartmentRow[] {
  const rows = [...input];
  for (const r of input) {
    if (r.budget_code && r.budget_code !== r.department_code && !rows.some((x) => x.department_code === r.budget_code)) {
      const name = budgetName(r.budget_name) || r.budget_code;
      rows.push({ department_code: r.budget_code, name, department_id: '', budget_code: r.budget_code, budget_name: r.budget_name, enabled_flag: 'Y', hr_enabled_flag: 'Y' });
    }
  }
  const parents = new Set(rows.filter((r) => r.budget_code && r.budget_code !== r.department_code).map((r) => r.budget_code));
  const prefix = commonPrefix(rows.filter((r) => !isTeam(r.name)).map((r) => r.name));
  const known = new Set(processCodes.map((c) => c.toUpperCase()));
  const out: DepartmentRow[] = rows.map((r) => {
    const level = isTeam(r.name)
      ? 'team'
      : r.budget_code === r.department_code || parents.has(r.department_code) || isPart(r.name)
        ? 'part'
        : 'unit';
    const shortName = level === 'team' ? r.name.trim() : shortDepartmentName(r.name, prefix);
    const processes = level === 'part' ? shortName.toUpperCase().split(/[\s/,&+-]+/).filter((t) => known.has(t)) : [];
    const enabled = r.enabled_flag !== 'N' && r.hr_enabled_flag !== 'N';
    const added = !input.includes(r);
    return {
      code: r.department_code,
      department: r.name,
      departmentId: r.department_id,
      level,
      shortName,
      processes,
      parent: '',
      selected: enabled,
      remark: added ? 'Parent (budget department), not in the search' : enabled ? undefined : 'Disabled in EMS or HR',
    };
  });

  const parts = out.filter((d) => d.level === 'part');
  const teams = out.filter((d) => d.level === 'team');
  // One team in the search: its parts belong to it.
  if (teams.length === 1) for (const p of parts) p.parent = teams[0].code;
  for (const d of out) {
    if (d.level !== 'unit') continue;
    const r = rows.find((x) => x.department_code === d.code);
    const budget = r?.budget_code && r.budget_code !== d.code ? parts.find((p) => p.code === r.budget_code) : undefined;
    const lead = d.shortName.split(' ')[0].toLowerCase();
    d.parent = (budget ?? parts.find((p) => p.shortName.toLowerCase() === lead))?.code ?? '';
  }
  // Same short name twice (e.g. an old unit and its successor): keep the enabled one's name.
  const seen = new Map<string, DepartmentRow>();
  for (const d of [...out].sort((a, b) => Number(b.selected) - Number(a.selected))) {
    const key = `${d.level}:${d.shortName.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.set(key, d);
      continue;
    }
    d.shortName = `${d.shortName} (${d.code})`;
    d.selected = false;
    d.remark = d.remark ?? `Same name as ${seen.get(key)!.code}`;
  }
  return out;
}
