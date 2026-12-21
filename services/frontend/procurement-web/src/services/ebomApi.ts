/** EBOM registration on procurement-api (/api/v1/ebom; docs/plans/ebom-plan.md, section 7). */
import type {
  CodeImportLine, EbomCategory, EbomItemInfo, EbomProblem, EbomProcess, HistoryFilter, HistoryPage, PartGroup, PartsChanges, PartsData,
  ProcessChanges, ProgressData, ProgressLevel, SaveMeta, SaveResult,
} from '../types/ebom';
import { itemsApi } from './itemsApi';
import { ApiError, request } from './procurementApi';

const BASE = '/api/v1/ebom';
/** Codes per item read (the API takes 500) and per EMS lookup (the API takes 200). */
const ITEMS_CHUNK = 200;
const enc = encodeURIComponent;

function query(params: Record<string, string | number | undefined>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${enc(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

const chunks = <T,>(list: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

export const ebomApi = {
  process: (token: string, code: string) => request<EbomProcess>(`${BASE}/processes/${enc(code)}`, { token }),
  /** Codes, rows and required types of one process, in one save. */
  saveProcess: (token: string, code: string, changes: Partial<ProcessChanges>, meta: SaveMeta) =>
    request<SaveResult>(`${BASE}/processes/${enc(code)}/save`, { method: 'POST', token, body: { ...changes, ...meta } }),
  /** Codes of a process from a list: codes, part groups, categories and models, in one save. */
  importCodes: (token: string, code: string, lines: readonly CodeImportLine[], meta: SaveMeta) =>
    request<SaveResult>(`${BASE}/processes/${enc(code)}/import`, { method: 'POST', token, body: { lines, ...meta } }),
  items: (token: string, codes: readonly string[]) =>
    request<{ items: EbomItemInfo[] }>(`${BASE}/items?${codes.map((c) => `codes=${enc(c)}`).join('&')}`, { token }),
  /** Codes in use (of a process, else of every process), substitute groups and models. */
  parts: (token: string, process?: string) => request<PartsData>(`${BASE}/parts${query({ process })}`, { token }),
  partGroups: (token: string) => request<{ items: PartGroup[] }>(`${BASE}/part-groups`, { token }),
  categories: (token: string) => request<{ items: EbomCategory[] }>(`${BASE}/categories`, { token }),
  saveParts: (token: string, changes: Partial<PartsChanges>, meta: SaveMeta) =>
    request<SaveResult>(`${BASE}/parts/save`, { method: 'POST', token, body: { ...changes, ...meta } }),
  history: (token: string, filter: HistoryFilter) =>
    request<HistoryPage>(`${BASE}/history${query({ ...filter })}`, { token }),
  undo: (token: string, saveId: string, note: string, dryRun: boolean) =>
    request<SaveResult>(`${BASE}/saves/${enc(saveId)}/undo`, { method: 'POST', token, body: { note, dry_run: dryRun } }),
  progress: (token: string, process: string, level: ProgressLevel, line = '') =>
    request<ProgressData>(`${BASE}/progress${query({ process, level, line })}`, { token }),
};

/** The problems of a refused save (422 EBOM_INVALID, 409 EBOM_UNDO_REFUSED); none for another failure. */
export function saveProblems(err: unknown): EbomProblem[] {
  return err instanceof ApiError && Array.isArray(err.body.errors) ? (err.body.errors as EbomProblem[]) : [];
}

/**
 * Details of typed or pasted codes: read from the catalogue; codes it lacks are looked up in EMS
 * once (which adds them to the catalogue) and read again. `unknown`: codes EMS does not have either.
 */
export async function lookupCodes(token: string, codes: readonly string[]): Promise<{ items: EbomItemInfo[]; unknown: string[] }> {
  const wanted = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
  const read = async (list: string[]) => (await Promise.all(chunks(list, ITEMS_CHUNK).map((c) => ebomApi.items(token, c)))).flatMap((r) => r.items);
  const first = wanted.length ? await read(wanted) : [];
  const missing = wanted.filter((c) => !first.some((i) => i.item === c && i.known));
  if (!missing.length) return { items: first, unknown: [] };
  for (const part of chunks(missing, ITEMS_CHUNK)) await itemsApi.lookup(token, part);
  const second = await read(missing);
  const found = new Map([...first, ...second].map((i) => [i.item, i]));
  return { items: [...found.values()], unknown: missing.filter((c) => !found.get(c)?.known) };
}
