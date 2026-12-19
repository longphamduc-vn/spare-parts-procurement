import type { NexacroItemInfo } from '../data/nexacroItems';
import type { ProcessType } from '../types/equipment';
import type { MinStockMode, ReplenishmentRule, SubstituteGroup } from '../types/replenishment';
import type { XlsxSheetOptions } from './xlsx';
import { DEFAULT_REMIND_DAYS, mergeCustomName, ruleConflicts, ruleKey } from './replenishment';

const MIN_MODES: Record<string, MinStockMode> = {
  OWN: 'OWN', TEAM: 'OWN',
  SHARED: 'SHARED', CODE: 'SHARED', COMMON: 'SHARED',
  POOLED: 'POOLED', SUM: 'POOLED', POOL: 'POOLED',
};

/** Every column the import reads (older files may still carry the group columns). */
export const RULE_TEMPLATE_COLUMNS = [
  'qcode',
  'custom_name',
  'team',
  'process',
  'cycle',
  'last_ordered',
  'remind_days',
  'min_stock',
  'target_stock',
  'min_mode',
  'order_qty',
  'model_production',
  'em_no',
  'owner_id',
  'substitute_group',
  'group_primary',
  'lead_time_days',
  'note',
  'description',
  'machine',
] as const;

export type RuleColumn = (typeof RULE_TEMPLATE_COLUMNS)[number];

/** Accepted header spellings (lower-cased, spaces/dashes normalised to "_"). */
const HEADER_ALIASES: Record<string, RuleColumn> = {
  qcode: 'qcode', q_code: 'qcode', code: 'qcode', item_code: 'qcode',
  custom_name: 'custom_name', name: 'custom_name', customname: 'custom_name',
  team: 'team', team_id: 'team',
  process: 'process', process_step: 'process',
  min_mode: 'min_mode', min_stock_mode: 'min_mode',
  cycle: 'cycle', purchase_cycle: 'cycle',
  last_ordered: 'last_ordered', last_order: 'last_ordered', last_ordered_at: 'last_ordered',
  remind_days: 'remind_days', remind: 'remind_days',
  min_stock: 'min_stock', min: 'min_stock', minimum_stock: 'min_stock',
  target_stock: 'target_stock', target: 'target_stock',
  order_qty: 'order_qty', qty: 'order_qty', quantity: 'order_qty',
  model_production: 'model_production', model: 'model_production', production_model: 'model_production',
  description: 'description', machine: 'machine',
  em_no: 'em_no', emno: 'em_no',
  owner_id: 'owner_id', owner: 'owner_id',
  substitute_group: 'substitute_group', group: 'substitute_group',
  group_primary: 'group_primary', primary: 'group_primary',
  note: 'note', notes: 'note',
  lead_time_days: 'lead_time_days', lead_time: 'lead_time_days', leadtime: 'lead_time_days',
};

const CYCLE_DAYS: Record<string, number> = { BIWEEKLY: 14, MONTHLY: 30, QUARTERLY: 90 };

export type ImportRowStatus = 'NEW' | 'UPDATE' | 'ERROR';

export interface ImportRow {
  /** 1-based line number in the pasted text / file, header included. */
  line: number;
  code: string;
  status: ImportRowStatus;
  errors: string[];
  warnings: string[];
  rule?: ReplenishmentRule;
  group?: { name: string; primary: boolean };
  /** Lead time for the code profile, when the file sets one. */
  leadTimeDays?: number;
  /** Custom name from the file; merged into the shared name with " / " when different. */
  customName?: string;
}

export interface ImportPreview {
  rows: ImportRow[];
  missingColumns: RuleColumn[];
  counts: Record<ImportRowStatus, number>;
}

export interface ImportContext {
  lookup: (code: string) => NexacroItemInfo | null;
  existingRules: readonly ReplenishmentRule[];
  /** Configured teams; the team column accepts an id or a name. */
  teams: readonly { id: string; name: string }[];
  makeId: () => string;
  existingGroups: readonly SubstituteGroup[];
  resolveOwner: (id: string) => string | null;
  /** Current custom name of a code, if any. */
  customNameFor?: (code: string) => string | undefined;
  currentUser: { employeeId: string; name: string };
  now: Date;
  /** Process codes from Settings. */
  processes: readonly string[];
  /** Processes a team handles (Settings > Teams); empty means all. */
  teamProcesses?: (teamId: string) => readonly string[];
}

function normaliseHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function parseCount(raw: string, label: string, errors: string[]): number | undefined {
  if (raw === '') return undefined;
  const n = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
    errors.push(`${label} must be a whole number >= 0 (got "${raw}")`);
    return undefined;
  }
  return n;
}

/** Accepts YYYY-MM-DD, YYYY/MM/DD, DD/MM/YYYY and Excel serial day numbers. */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return toIsoDate(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) return toIsoDate(+m[3], +m[2], +m[1]);
  if (/^\d{5}$/.test(s)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000);
    return d.toISOString();
  }
  return null;
}

function toIsoDate(y: number, mo: number, d: number): string | null {
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString();
}

function parseCycle(raw: string, errors: string[]): number | undefined {
  if (raw === '') return undefined;
  const key = raw.toUpperCase().replace(/[\s-]+/g, '');
  if (CYCLE_DAYS[key]) return CYCLE_DAYS[key];
  const n = Number(key.replace(/DAYS?$/, ''));
  if (Number.isInteger(n) && n > 0) return n;
  errors.push(`cycle must be BIWEEKLY, MONTHLY, QUARTERLY or a number of days (got "${raw}")`);
  return undefined;
}

const isHeaderRow = (row: readonly string[]) => row.some((h) => HEADER_ALIASES[normaliseHeader(h)] === 'qcode');

/** The table from its header row on: the template's first row is an instruction for the user. */
export function dropNoticeRows(table: string[][]): string[][] {
  return table.slice(noticeRowCount(table));
}

/** Rows above the header row; the preview adds them to its line numbers so they match the sheet. */
export function noticeRowCount(table: readonly (readonly string[])[]): number {
  return Math.max(0, table.slice(0, 3).findIndex(isHeaderRow));
}

/** Columns an export fills for information; a row with nothing else is a cleared row. */
const INFO_COLUMNS: ReadonlySet<RuleColumn> = new Set(['description', 'machine']);

/** Validate parsed table rows (first row = header) into a preview. Nothing is applied. */
export function previewRuleImport(rawTable: string[][], ctx: ImportContext): ImportPreview {
  const counts: Record<ImportRowStatus, number> = { NEW: 0, UPDATE: 0, ERROR: 0 };
  const table = dropNoticeRows(rawTable);
  const firstLine = noticeRowCount(rawTable) + 2;
  if (table.length === 0) return { rows: [], missingColumns: ['qcode'], counts };
  const columnIndex = new Map<RuleColumn, number>();
  table[0].forEach((h, i) => {
    const col = HEADER_ALIASES[normaliseHeader(h)];
    if (col && !columnIndex.has(col)) columnIndex.set(col, i);
  });
  if (!columnIndex.has('qcode')) return { rows: [], missingColumns: ['qcode'], counts };

  const groupByCode = new Map<string, SubstituteGroup>();
  ctx.existingGroups.forEach((g) => g.codes.forEach((c) => groupByCode.set(c, g)));

  const nowIso = ctx.now.toISOString();
  const rows: ImportRow[] = [];
  const lastLineForKey = new Map<string, number>();

  table.slice(1).forEach((cells, idx) => {
    const line = idx + firstLine;
    const get = (col: RuleColumn) => {
      const i = columnIndex.get(col);
      return i === undefined ? '' : (cells[i] ?? '').trim();
    };
    // Locked information cells stay when a user clears a row in the sheet: such a row is skipped.
    if ([...columnIndex.keys()].every((col) => INFO_COLUMNS.has(col) || get(col) === '')) return;
    const errors: string[] = [];
    const warnings: string[] = [];
    const code = get('qcode').toUpperCase().replace(/\s+/g, '');

    const item = code ? ctx.lookup(code) : null;
    if (!code) errors.push('qcode is empty');
    else if (!item) errors.push(`Q-Code ${code} not found in the catalog`);

    const intervalDays = parseCycle(get('cycle'), errors);
    const minStock = parseCount(get('min_stock'), 'min_stock', errors);
    const targetStock = parseCount(get('target_stock'), 'target_stock', errors);
    const remindDays = parseCount(get('remind_days'), 'remind_days', errors);
    let orderQty = parseCount(get('order_qty'), 'order_qty', errors);
    const leadTimeDays = parseCount(get('lead_time_days'), 'lead_time_days', errors);

    if (intervalDays === undefined && minStock === undefined && errors.length === 0) {
      errors.push('Set a cycle, a min_stock, or both');
    }
    if (minStock !== undefined && targetStock !== undefined && targetStock < minStock) {
      errors.push(`target_stock (${targetStock}) is below min_stock (${minStock})`);
    }

    let lastOrderedAt = nowIso;
    if (intervalDays !== undefined) {
      const rawDate = get('last_ordered');
      const parsed = rawDate ? parseDate(rawDate) : null;
      if (rawDate && !parsed) errors.push(`last_ordered "${rawDate}" is not a valid date`);
      else if (!rawDate) warnings.push('last_ordered empty: counting the cycle from today');
      if (parsed) lastOrderedAt = parsed;
    }

    const moq = item?.min_order_qty || 1;
    if (orderQty === undefined || orderQty === 0) {
      orderQty = minStock !== undefined ? Math.max(moq, (targetStock ?? minStock) - minStock) : moq;
      warnings.push(`order_qty empty: using ${orderQty}`);
    } else if (orderQty % moq !== 0) {
      warnings.push(`order_qty ${orderQty} is not a multiple of MOQ ${moq}; suggestions round up`);
    }

    const rawTeam = get('team');
    const team = rawTeam
      ? ctx.teams.find((t) => t.id.toLowerCase() === rawTeam.toLowerCase() || t.name.toLowerCase() === rawTeam.toLowerCase())?.id
      : undefined;
    if (!rawTeam) errors.push(`team is empty (${ctx.teams.map((t) => t.id).join(', ')})`);
    else if (!team) errors.push(`team "${rawTeam}" is not configured (${ctx.teams.map((t) => t.id).join(', ')})`);

    const rawProcess = get('process').toUpperCase();
    const processStep: ProcessType | undefined = ctx.processes.find((x) => x === rawProcess);
    if (!rawProcess) errors.push(`process is empty: a rule is registered for one process (${ctx.processes.join(', ')})`);
    else if (!processStep) errors.push(`process "${rawProcess}" must be one of ${ctx.processes.join(', ')}`);
    const handled = team && processStep ? ctx.teamProcesses?.(team) ?? [] : [];
    if (processStep && handled.length && !handled.includes(processStep)) warnings.push(`team ${team} does not handle ${processStep} (Settings > Teams)`);

    const rawMode = get('min_mode').toUpperCase();
    const minStockMode = rawMode ? MIN_MODES[rawMode] : undefined;
    if (rawMode && !minStockMode) errors.push(`min_mode "${rawMode}" must be OWN, SHARED or POOLED`);
    if (minStockMode && minStock === undefined) warnings.push('min_mode ignored: no min_stock');

    let ownerId = ctx.currentUser.employeeId;
    let ownerName = ctx.currentUser.name;
    const rawOwner = get('owner_id');
    if (rawOwner && rawOwner !== ctx.currentUser.employeeId) {
      const name = ctx.resolveOwner(rawOwner);
      if (name) {
        ownerId = rawOwner;
        ownerName = name;
      } else {
        errors.push(`owner_id ${rawOwner} is not in the personnel list`);
      }
    }

    const groupName = get('substitute_group');
    if (groupName && code) {
      const current = groupByCode.get(code);
      if (current && current.name !== groupName) {
        errors.push(`${code} is already in substitute group "${current.name}"`);
      }
    }

    const key = ruleKey({ itemCode: code, team: team ?? '', processStep });
    const existing = code && team ? ctx.existingRules.find((r) => ruleKey(r) === key) : undefined;
    const prevLine = lastLineForKey.get(key);
    if (code && prevLine !== undefined) {
      warnings.push(`Duplicate of line ${prevLine}; this line wins`);
      const prev = rows.find((r) => r.line === prevLine);
      if (prev && prev.status !== 'ERROR') {
        counts[prev.status]--;
        prev.status = 'ERROR';
        prev.errors.push(`Overridden by line ${line}`);
        counts.ERROR++;
      }
    }
    if (code) lastLineForKey.set(key, line);

    // Only one SHARED minimum per code, counting existing rules and earlier rows of the file.
    if (code && team && minStock !== undefined && minStockMode === 'SHARED') {
      const others = [
        ...ctx.existingRules.filter((r) => ruleKey(r) !== key),
        ...rows.filter((r) => r.status !== 'ERROR' && r.rule && ruleKey(r.rule) !== key).map((r) => r.rule!),
      ];
      const candidate = { id: existing?.id ?? '', itemCode: code, team, processStep, minStock, minStockMode } as ReplenishmentRule;
      errors.push(...ruleConflicts(candidate, others).filter((m) => m.includes('shared minimum')));
    }

    const status: ImportRowStatus = errors.length > 0 ? 'ERROR' : existing ? 'UPDATE' : 'NEW';
    counts[status]++;

    const row: ImportRow = { line, code, status, errors, warnings };
    if (status !== 'ERROR') {
      row.rule = {
        id: existing?.id ?? ctx.makeId(),
        itemCode: code,
        team: team!,
        processStep,
        minStockMode: minStock !== undefined ? minStockMode ?? existing?.minStockMode : undefined,
        periodic:
          intervalDays !== undefined
            ? { intervalDays, lastOrderedAt, remindDays: remindDays ?? DEFAULT_REMIND_DAYS }
            : undefined,
        minStock,
        targetStock,
        orderQty,
        demandType: existing?.demandType,
        emNo: get('em_no') || undefined,
        modelProduction: get('model_production') || undefined,
        ownerId,
        ownerName,
        note: get('note') || undefined,
        paused: existing?.paused,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      if (groupName) {
        row.group = { name: groupName, primary: /^(y|yes|x|1|true)$/i.test(get('group_primary')) };
      }
      if (leadTimeDays) row.leadTimeDays = leadTimeDays;
      const name = get('custom_name');
      const existingName = ctx.customNameFor?.(code);
      if (name) {
        row.customName = name;
        const merged = mergeCustomName(existingName, name);
        if (existingName && merged !== existingName) warnings.push(`Name becomes "${merged}"`);
      }
    }
    rows.push(row);
  });

  const missingColumns = RULE_TEMPLATE_COLUMNS.filter((c) => !columnIndex.has(c));
  return { rows, missingColumns, counts };
}

export type ImportMode = 'MERGE' | 'ADD_ONLY' | 'REPLACE';

export interface ImportResult {
  rules: ReplenishmentRule[];
  groups: SubstituteGroup[];
  /** Lead times to store on code profiles. */
  leadTimes: Record<string, number>;
  /** Custom names to store (shared names extended with " / " where teams differ). */
  customNames: Record<string, string>;
  applied: number;
  skipped: number;
}

/** Apply valid preview rows to the current rules and groups. Pure; returns new arrays. */
export function applyRuleImport(
  preview: ImportPreview,
  mode: ImportMode,
  rules: readonly ReplenishmentRule[],
  groups: readonly SubstituteGroup[],
  user: { employeeId: string },
  now: Date,
  makeId: () => string,
  customNameFor: (code: string) => string | undefined = () => undefined,
): ImportResult {
  const byKey = new Map(mode === 'REPLACE' ? [] : rules.map((r) => [ruleKey(r), r] as const));
  let applied = 0;
  let skipped = 0;

  const leadTimes: Record<string, number> = {};
  const customNames: Record<string, string> = {};
  const groupRows = new Map<string, { codes: string[]; primary?: string; explicitPrimary: boolean }>();
  for (const row of preview.rows) {
    if (row.status === 'ERROR' || !row.rule) continue;
    const key = ruleKey(row.rule);
    if (mode === 'ADD_ONLY' && byKey.has(key)) {
      skipped++;
      continue;
    }
    byKey.set(key, row.rule);
    applied++;
    if (row.leadTimeDays) leadTimes[row.code] = row.leadTimeDays;
    if (row.customName) {
      const merged = mergeCustomName(customNames[row.code] ?? customNameFor(row.code), row.customName);
      if (merged !== customNameFor(row.code)) customNames[row.code] = merged;
    }
    if (row.group) {
      const entry = groupRows.get(row.group.name) ?? { codes: [], explicitPrimary: false };
      if (!entry.codes.includes(row.code)) entry.codes.push(row.code);
      // First member is primary by default; an explicit group_primary=Y overrides it.
      if (row.group.primary) {
        entry.primary = row.code;
        entry.explicitPrimary = true;
      } else if (!entry.primary) {
        entry.primary = row.code;
      }
      groupRows.set(row.group.name, entry);
    }
  }

  const nowIso = now.toISOString();
  const nextGroups = groups.map((g) => ({ ...g, codes: [...g.codes] }));
  for (const [name, entry] of groupRows) {
    const existing = nextGroups.find((g) => g.name === name);
    if (existing) {
      for (const c of entry.codes) if (!existing.codes.includes(c)) existing.codes.push(c);
      // Keep the existing primary unless the file marks a new one explicitly.
      if (entry.explicitPrimary && entry.primary) existing.primaryCode = entry.primary;
      existing.updatedAt = nowIso;
    } else {
      nextGroups.push({
        id: makeId(),
        name,
        direction: 'TWO_WAY',
        primaryCode: entry.primary ?? entry.codes[0],
        codes: entry.codes,
        createdBy: user.employeeId,
        updatedAt: nowIso,
      });
    }
  }

  return { rules: [...byKey.values()], groups: nextGroups, leadTimes, customNames, applied, skipped };
}

/**
 * The template and the export, column by column: readable titles (the import also reads the keys),
 * the rule first, then the code's own team name and lead time. Substitute groups have their own file.
 */
/** Read-only facts an export shows next to a rule. */
export interface RuleInfo {
  description?: string;
  machine?: string;
}

export const RULE_TEMPLATE_LAYOUT: readonly { key: RuleColumn; title: string; required?: boolean; /** Shown for information: locked in the sheet, ignored on import. */ info?: boolean }[] = [
  { key: 'qcode', title: 'Q-Code', required: true },
  { key: 'description', title: 'Description', info: true },
  { key: 'team', title: 'Team', required: true },
  { key: 'process', title: 'Process', required: true },
  { key: 'model_production', title: 'Model production' },
  { key: 'machine', title: 'Machine', info: true },
  { key: 'min_stock', title: 'Min stock' },
  { key: 'target_stock', title: 'Target stock' },
  { key: 'min_mode', title: 'Min mode' },
  { key: 'cycle', title: 'Cycle' },
  { key: 'last_ordered', title: 'Last ordered' },
  { key: 'remind_days', title: 'Remind days' },
  { key: 'order_qty', title: 'Order qty' },
  { key: 'em_no', title: 'EM No' },
  { key: 'owner_id', title: 'Owner ID' },
  { key: 'note', title: 'Note' },
  { key: 'custom_name', title: 'Name' },
  { key: 'lead_time_days', title: 'Lead time days' },
];

const TEMPLATE_HEADER = RULE_TEMPLATE_LAYOUT.map((c) => c.title);

/** Rules as template rows, header first, so an export imports back. */
export function exportRulesTable(
  rules: readonly ReplenishmentRule[],
  leadTimeFor: (code: string) => number | undefined = () => undefined,
  customNameFor: (code: string) => string | undefined = () => undefined,
  info: (rule: ReplenishmentRule) => RuleInfo = () => ({}),
): (string | number | undefined)[][] {
  const cycleName = (days: number) =>
    Object.entries(CYCLE_DAYS).find(([, d]) => d === days)?.[0] ?? String(days);
  const value = (r: ReplenishmentRule, key: RuleColumn): string | number | undefined => {
    switch (key) {
      case 'qcode': return r.itemCode;
      case 'team': return r.team;
      case 'process': return r.processStep;
      case 'min_stock': return r.minStock;
      case 'target_stock': return r.targetStock;
      case 'min_mode': return r.minStock !== undefined ? r.minStockMode ?? 'OWN' : '';
      case 'cycle': return r.periodic ? cycleName(r.periodic.intervalDays) : '';
      case 'last_ordered': return r.periodic ? r.periodic.lastOrderedAt.slice(0, 10) : '';
      case 'remind_days': return r.periodic ? r.periodic.remindDays : '';
      case 'order_qty': return r.orderQty;
      case 'model_production': return r.modelProduction;
      case 'description': return info(r).description;
      case 'machine': return info(r).machine;
      case 'em_no': return r.emNo;
      case 'owner_id': return r.ownerId;
      case 'note': return r.note;
      case 'custom_name': return customNameFor(r.itemCode);
      case 'lead_time_days': return leadTimeFor(r.itemCode);
      default: return '';
    }
  };
  return [TEMPLATE_HEADER, ...rules.map((r) => RULE_TEMPLATE_LAYOUT.map((c) => value(r, c.key)))];
}

/**
 * Template with example rows: a pooled minimum for two teams, and a periodic rule. The teams and
 * processes are the user's own from Settings (none in code); the second team row is left out
 * when Settings has a single team.
 */
export interface TemplateExample {
  teams: readonly string[];
  processes: readonly string[];
}

/** The template's example teams and processes: active ones from Settings, the current team first. */
export function templateExample(
  teams: readonly { id: string; active: boolean }[],
  processes: readonly { code: string; active: boolean }[],
  currentTeam: string,
): TemplateExample {
  const active = teams.filter((t) => t.active).map((t) => t.id);
  return {
    teams: [...new Set([currentTeam, ...active].filter((id) => active.includes(id)))],
    processes: processes.filter((p) => p.active).map((p) => p.code),
  };
}

export function ruleTemplateTable(example: TemplateExample): string[][] {
  const row = (v: Partial<Record<RuleColumn, string>>) => RULE_TEMPLATE_LAYOUT.map((c) => v[c.key] ?? '');
  const [team = '', otherTeam] = example.teams;
  const [process = '', otherProcess = process] = example.processes;
  return [
    TEMPLATE_HEADER,
    row({ qcode: 'QCAC06726', team, min_stock: '10', target_stock: '20', min_mode: 'POOLED', order_qty: '20', process, note: 'Min stock, pooled with other teams', custom_name: 'Air hose 6mm', lead_time_days: '14' }),
    ...(otherTeam ? [row({ qcode: 'QCAC06726', team: otherTeam, process: otherProcess, min_stock: '6', min_mode: 'POOLED', note: 'Same code, another team' })] : []),
    row({ qcode: 'QCAD08935', team, process, cycle: 'MONTHLY', last_ordered: '2026-11-01', remind_days: '7', order_qty: '20', note: 'Periodic for one process', lead_time_days: '21' }),
  ];
}

/**
 * How the template and the export look in Excel: the instruction row, dropdowns for the columns with
 * fixed values, locked information columns, and the required columns' headers highlighted.
 */
export function ruleSheetOptions(example: TemplateExample, notice: string, hints?: Readonly<Record<number, string>>): XlsxSheetOptions {
  const at = (key: RuleColumn) => RULE_TEMPLATE_LAYOUT.findIndex((c) => c.key === key);
  const all = RULE_TEMPLATE_LAYOUT.map((c, i) => ({ c, i }));
  return {
    // Prefer the per-column hint row when provided so instructions are not duplicated across two yellow rows.
    ...(hints ? { hints, columnHints: true } : { notice }),
    lists: {
      [at('team')]: example.teams,
      [at('process')]: example.processes,
      [at('min_mode')]: ['OWN', 'SHARED', 'POOLED'],
      [at('cycle')]: Object.keys(CYCLE_DAYS),
    },
    readOnly: all.filter(({ c }) => c.info).map(({ i }) => i),
    required: all.filter(({ c }) => c.required).map(({ i }) => i),
  };
}
