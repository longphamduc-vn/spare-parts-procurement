import type { RequisitionItem } from '../types/requisition';
import type { SessionDecision } from './leaderReview';

/**
 * SG: the monthly cost target of the leader review, entered by the LEC of each team.
 *
 * Two levels per team and month: the department (team) total, and a target per process.
 * A month may go over a target; when the session being recorded adds spend to a team or a
 * process that is over, the reason must be written first. Spend of a month = requisitions of
 * the team the leader approved in that month (meeting date) + what the current session would
 * approve (every item in it is approved unless an exception says otherwise).
 */

/** Process key of a requisition; requisitions without a process count under "—". */
export const NO_PROCESS = '—';
export const processKey = (r: Pick<RequisitionItem, 'processStep'>) => r.processStep?.trim() || NO_PROCESS;
/** Key of the department (team) total in `overReasons` and `missingReasons`. */
export const TEAM_KEY = '__TEAM__';

/** "YYYY-MM" of an ISO date or datetime. */
export const monthOf = (iso: string | undefined) => (iso ?? '').slice(0, 7);

/** Months "YYYY-MM" from `from` to `to` (inclusive), at most `max`; empty when `to` is before `from`. */
export function monthRange(from: string, to: string, max = 24): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number);
  const end = to.slice(0, 7);
  while (out.length < max) {
    const cur = `${y}-${String(m).padStart(2, '0')}`;
    if (cur > end) break;
    out.push(cur);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

export interface SgMonth {
  /** Department (team) target in USD for the month. */
  teamTarget: number | null;
  /** Target in USD per process. */
  targets: Record<string, number>;
  /** Why the team (TEAM_KEY) or a process went over its target this month. */
  overReasons: Record<string, string>;
  /** Processes the LEC added for the team this month (any process of the master data). */
  processes?: string[];
}

/** localStorage key of the SG targets (Settings > SG targets) and over reasons (leader review). */
export const SG_STORE_KEY = 'ops_procurement_sg_targets_v2';

/** Stored SG data: "YYYY-MM" -> team id -> month of that team. */
export type SgStore = Record<string, Record<string, SgMonth>>;

export const emptySgMonth = (): SgMonth => ({ teamTarget: null, targets: {}, overReasons: {} });

/** Only LEC (APPROVER) and admin enter SG targets and over reasons. */
export const canEditSg = (role: string) => role === 'APPROVER' || role === 'ADMIN';

const qtyOf = (r: RequisitionItem) => r.approvedQuantity ?? r.quantity;
const price = (r: RequisitionItem) => r.estimatedPrice || 0;

/** Month in which the leader approved the requisition (session date first), or "" when not approved by the leader. */
export function leaderApprovalMonth(r: RequisitionItem): string {
  const d = r.leaderDecision;
  if (!d || d.outcome !== 'APPROVE') return '';
  return monthOf(d.sessionDate || d.at);
}

export interface SgRow {
  process: string;
  target: number | null;
  /** Approved by the leader earlier this month. */
  approved: number;
  /** Would be approved by the session being recorded. */
  session: number;
  /** approved + session. */
  projected: number;
  /** projected - target, when there is a target. */
  over: number | null;
  overReason: string;
}

export interface SgOverview {
  month: string;
  team: string;
  rows: SgRow[];
  /** Department total: target = the team target. */
  total: SgRow;
  /** Sum of the process targets (to compare with the team target). */
  processTargetSum: number;
  /** TEAM_KEY and / or processes over target, with spend in this session and no written reason. */
  missingReasons: string[];
}

function row(process: string, target: number | null, approved: number, session: number, overReason: string): SgRow {
  const projected = approved + session;
  return { process, target, approved, session, projected, over: target === null ? null : projected - target, overReason };
}

/**
 * SG overview of one team for a month. `session` are the requisitions of the session being
 * prepared (all teams; only `team`'s count), `decisions` its exceptions (a rejected or sent-back
 * requisition adds nothing; an approved quantity replaces the requested one).
 * Processes shown: `processes` (e.g. the team's processes) plus every process with a target or spend.
 */
export function sgOverview(
  month: string,
  team: string,
  requisitions: readonly RequisitionItem[],
  session: readonly RequisitionItem[],
  decisions: Readonly<Record<string, SessionDecision>>,
  data: SgMonth | undefined,
  processes: readonly string[] = [],
): SgOverview {
  const m = data ?? emptySgMonth();
  const mine = (r: RequisitionItem) => (r.team ?? '') === team;
  const approved = new Map<string, number>();
  const inSession = new Map<string, number>();
  const sessionIds = new Set(session.map((r) => r.id));
  for (const r of requisitions) {
    if (!mine(r) || sessionIds.has(r.id) || leaderApprovalMonth(r) !== month) continue;
    approved.set(processKey(r), (approved.get(processKey(r)) ?? 0) + qtyOf(r) * price(r));
  }
  for (const r of session) {
    if (!mine(r)) continue;
    const d = decisions[r.id];
    if (d && d.outcome !== 'APPROVE') continue;
    const qty = d?.approvedQty ?? qtyOf(r);
    inSession.set(processKey(r), (inSession.get(processKey(r)) ?? 0) + qty * price(r));
  }
  const keys = new Set<string>([...processes, ...(m.processes ?? []), ...Object.keys(m.targets), ...approved.keys(), ...inSession.keys()]);
  const rows = [...keys]
    .sort()
    .map((p) => row(p, m.targets[p] ?? null, approved.get(p) ?? 0, inSession.get(p) ?? 0, m.overReasons[p] ?? ''));
  const sum = (f: (r: SgRow) => number) => rows.reduce((n, r) => n + f(r), 0);
  const total = row(TEAM_KEY, m.teamTarget, sum((r) => r.approved), sum((r) => r.session), m.overReasons[TEAM_KEY] ?? '');
  const needsReason = (r: SgRow) => r.over !== null && r.over > 0 && r.session > 0 && !r.overReason.trim();
  return {
    month,
    team,
    rows,
    total,
    processTargetSum: Object.values(m.targets).reduce((n, v) => n + v, 0),
    missingReasons: [...(needsReason(total) ? [TEAM_KEY] : []), ...rows.filter(needsReason).map((r) => r.process)],
  };
}

/** Teams with requisitions in the session (the SG of each must be checked before recording). */
export const sessionTeams = (session: readonly RequisitionItem[]) => [...new Set(session.map((r) => r.team ?? ''))];

/** Grid row key of the department (team total) in Settings > SG targets. */
export const SG_DEPT_ROW = 'DEPT';

/**
 * Applies the SG grid of one team (rows = DEPT and processes, a column per month) to the store.
 * `upserts` carry the row drafts (process + one value per month, '' = no target) and the key of
 * the row they replace; `deletes` the keys of removed rows (their targets are cleared).
 */
export function applySgGrid(
  store: SgStore,
  team: string,
  months: readonly string[],
  upserts: readonly { draft: Record<string, unknown>; key: string; isNew: boolean }[],
  deletes: readonly string[],
): SgStore {
  const next: SgStore = { ...store };
  const edit = (mo: string, patch: (m: SgMonth) => void) => {
    const cur = next[mo]?.[team] ?? emptySgMonth();
    const m: SgMonth = { teamTarget: cur.teamTarget, targets: { ...cur.targets }, overReasons: { ...cur.overReasons }, processes: [...(cur.processes ?? [])] };
    patch(m);
    next[mo] = { ...(next[mo] ?? {}), [team]: m };
  };
  const clear = (proc: string) =>
    months.forEach((mo) =>
      edit(mo, (m) => {
        if (proc === SG_DEPT_ROW) m.teamTarget = null;
        else {
          delete m.targets[proc];
          m.processes = (m.processes ?? []).filter((p) => p !== proc);
        }
      }),
    );
  for (const key of deletes) clear(key);
  for (const { draft, key, isNew } of upserts) {
    const proc = String(draft.process ?? '').trim();
    if (!isNew && key !== proc) clear(key);
    for (const mo of months) {
      const raw = draft[mo];
      const v = raw === '' || raw === null || raw === undefined ? null : Math.max(0, Number(raw));
      edit(mo, (m) => {
        if (proc === SG_DEPT_ROW) {
          m.teamTarget = v;
          return;
        }
        if (!(m.processes ?? []).includes(proc)) m.processes = [...(m.processes ?? []), proc];
        if (v === null) delete m.targets[proc];
        else m.targets[proc] = v;
      });
    }
  }
  return next;
}

/** LEC's reason groups behind a spend, largest amount first (empty group = not grouped yet). */
export type GroupSpend = { group: string; amount: number }[];

/**
 * What the team's open requisitions are for, per process and for the department (TEAM_KEY): LEC's
 * reason groups with their amounts. The SG card shows it as the over reason until one is written.
 */
export function reasonGroupsByProcess(reqs: readonly RequisitionItem[], team: string): Record<string, GroupSpend> {
  const by = new Map<string, Map<string, number>>();
  const put = (key: string, group: string, amount: number) => {
    const m = by.get(key) ?? new Map<string, number>();
    m.set(group, (m.get(group) ?? 0) + amount);
    by.set(key, m);
  };
  for (const r of reqs) {
    if ((r.team ?? '') !== team) continue;
    const amount = (r.approvedQuantity ?? r.quantity) * (r.estimatedPrice || 0);
    put(processKey(r), r.reasonGroup ?? '', amount);
    put(TEAM_KEY, r.reasonGroup ?? '', amount);
  }
  return Object.fromEntries(
    [...by.entries()].map(([k, m]) => [k, [...m.entries()].map(([group, amount]) => ({ group, amount })).sort((a, b) => b.amount - a.amount)]),
  );
}

const hasTargets = (m?: SgMonth) => !!m && (m.teamTarget !== null || Object.keys(m.targets).length > 0);

/**
 * Months of `months` with no target for `team` get the targets of the last month before them
 * that has some (carried forward; over reasons are not copied). Months with targets stay.
 * Returns the new store and the months filled.
 */
export function fillEmptySgMonths(store: SgStore, team: string, months: readonly string[]): { store: SgStore; filled: string[] } {
  const known = Object.keys(store).filter((mo) => hasTargets(store[mo]?.[team])).sort();
  const out: SgStore = { ...store };
  const filled: string[] = [];
  let last: SgMonth | undefined;
  const first = [...months].sort()[0];
  for (const mo of known) if (first && mo < first) last = store[mo][team];
  for (const mo of [...months].sort()) {
    const cur = out[mo]?.[team];
    if (hasTargets(cur)) {
      last = cur;
      continue;
    }
    if (!last) continue;
    out[mo] = { ...out[mo], [team]: { teamTarget: last.teamTarget, targets: { ...last.targets }, overReasons: cur?.overReasons ?? {}, processes: last.processes ? [...last.processes] : undefined } };
    filled.push(mo);
  }
  return { store: out, filled };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "Jan.26", "Jan-2026", "2026-01" -> "2026-01"; anything else (Total, blank) -> "". */
export function bpMonth(cell: string): string {
  const c = cell.trim().toLowerCase();
  const iso = /^(\d{4})-(\d{2})$/.exec(c);
  if (iso) return `${iso[1]}-${iso[2]}`;
  const m = /^([a-z]{3})[a-z]*[.\-/ ]?(\d{2}|\d{4})$/.exec(c);
  const idx = m ? MONTHS.indexOf(m[1]) : -1;
  if (!m || idx < 0) return '';
  const y = m[2].length === 2 ? `20${m[2]}` : m[2];
  return `${y}-${String(idx + 1).padStart(2, '0')}`;
}

/** " 101,319 " -> 101319; blank or "-" -> null; not a number -> NaN. */
function bpNumber(cell: string): number | null {
  const c = cell.trim().replace(/,/g, '');
  if (!c || c === '-') return null;
  return Number(c);
}

export interface BpImport {
  /** Team id -> "YYYY-MM" -> department target (USD). */
  targets: Record<string, Record<string, number>>;
  months: string[];
  /** Team names of the paste that are not teams of Settings. */
  unknownTeams: string[];
  errors: string[];
}

const normName = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The BP table pasted from Excel: a header row of months ("Jan.26" … "Dec.27", Total columns
 * left out), then one row per team: its name and the USD target of each month.
 */
export function parseBpTable(text: string, teams: readonly { id: string; name: string }[]): BpImport {
  const rows = text.split(/\r?\n/).map((l) => l.split('\t'));
  const out: BpImport = { targets: {}, months: [], unknownTeams: [], errors: [] };
  const header = rows.findIndex((r) => r.filter((c) => bpMonth(c)).length >= 1);
  if (header < 0) {
    out.errors.push('No row of months (Jan.26, Feb.26, …) found');
    return out;
  }
  const cols = rows[header].map(bpMonth);
  out.months = cols.filter(Boolean);
  const byName = new Map(teams.flatMap((t) => [[normName(t.name), t.id], [normName(t.id), t.id]] as [string, string][]));
  for (const r of rows.slice(header + 1)) {
    const name = (r[0] ?? '').trim();
    if (!name) continue;
    const id = byName.get(normName(name));
    if (!id) {
      out.unknownTeams.push(name);
      continue;
    }
    cols.forEach((mo, i) => {
      if (!mo) return;
      const v = bpNumber(r[i] ?? '');
      if (v === null) return;
      if (!Number.isFinite(v) || v < 0) out.errors.push(`${name} ${mo}: "${(r[i] ?? '').trim()}" is not an amount`);
      else (out.targets[id] ??= {})[mo] = v;
    });
  }
  return out;
}

/** Writes the department targets of a BP import; process targets and over reasons are kept. */
export function applyBpTargets(store: SgStore, targets: BpImport['targets']): SgStore {
  const out: SgStore = { ...store };
  for (const [team, months] of Object.entries(targets))
    for (const [mo, v] of Object.entries(months)) {
      const cur = out[mo]?.[team] ?? emptySgMonth();
      out[mo] = { ...out[mo], [team]: { ...cur, teamTarget: v } };
    }
  return out;
}

/** BP targets as defaults: only months where the team has no department target yet. */
export function fillBpDefaults(store: SgStore, targets: BpImport['targets']): SgStore {
  let out = store;
  for (const [team, months] of Object.entries(targets))
    for (const [mo, v] of Object.entries(months)) {
      const cur = out[mo]?.[team];
      if (cur && cur.teamTarget !== null) continue;
      if (out === store) out = { ...store };
      out[mo] = { ...out[mo], [team]: { ...(cur ?? emptySgMonth()), teamTarget: v } };
    }
  return out;
}
