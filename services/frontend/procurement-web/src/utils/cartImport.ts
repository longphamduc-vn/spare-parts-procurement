import type { CartEntry } from '../context/ReplenishmentContext';
import type { NexacroItemInfo } from '../data/nexacroItems';
import type { QuotePurpose, QuoteSpec, RequisitionPurpose } from '../types/requisition';
import type { PrepLineFields } from '../types/replenishment';
import { PURCHASE_REASONS } from './purchaseReasons';
import { QUOTE_PURPOSES } from './requisitionPurpose';

/**
 * Registration lines from Excel (a file or a pasted table), one template per tab: purchases or
 * quote requests. Columns are found by their title, so their order is free. The import refuses only
 * what it cannot read; a line missing a field goes to the cart and its checks ask for it there.
 */

export type CartImportKey =
  | 'code' | 'qty' | 'process' | 'lines' | 'machine' | 'demandType' | 'purchaseReason' | 'neededBy' | 'usageStart'
  | 'usageEnd' | 'problem' | 'situation' | 'quotePurpose' | 'quoteDue' | 'chemical' | 'specOrder' | 'viDescription'
  | 'drawingSubmitter';

/** Template titles (English in both languages, as other templates) and an example value. */
export const CART_IMPORT_FIELDS: Record<CartImportKey, { title: string; example: string; date?: boolean }> = {
  code: { title: 'Q-Code', example: 'QCAD05054' },
  qty: { title: 'Quantity', example: '2' },
  process: { title: 'Process', example: 'PA' },
  lines: { title: 'Lines', example: '#201, #202' },
  machine: { title: 'Machine', example: 'CLEAN' },
  demandType: { title: 'Demand type', example: 'MP' },
  purchaseReason: { title: 'Purchase reason', example: 'PM_TIME' },
  neededBy: { title: 'Need by', example: '2027-01-31', date: true },
  usageStart: { title: 'Usage start', example: '2027-01-31', date: true },
  usageEnd: { title: 'Usage end', example: '2027-02-28', date: true },
  problem: { title: 'Problem', example: 'Roller worn, film peels badly' },
  situation: { title: 'Current situation', example: 'Line running, 1 EA left' },
  quotePurpose: { title: 'Quote purpose', example: 'BUDGET' },
  quoteDue: { title: 'Price needed by', example: '2027-01-15', date: true },
  chemical: { title: 'Chemical (Y/N)', example: 'N' },
  specOrder: { title: 'Standard / Special', example: 'SPECIAL' },
  viDescription: { title: 'Vietnamese description', example: 'Tên hàng tiếng Việt: Con lăn bóc film; Chất liệu: nhôm' },
  drawingSubmitter: { title: 'Drawings sent by', example: '' },
};

const SPEC_COLUMNS: CartImportKey[] = ['chemical', 'specOrder', 'viDescription', 'drawingSubmitter'];

/** The columns of each tab's template, in order; the first two are required. */
export const CART_IMPORT_COLUMNS: Record<RequisitionPurpose, readonly CartImportKey[]> = {
  PURCHASE: ['code', 'qty', 'process', 'lines', 'machine', 'demandType', 'purchaseReason', 'neededBy', 'usageStart', 'usageEnd',
    'problem', 'situation', ...SPEC_COLUMNS],
  QUOTE_ONLY: ['code', 'qty', 'quotePurpose', 'quoteDue', ...SPEC_COLUMNS, 'process', 'lines', 'machine'],
};
export const REQUIRED_KEYS: readonly CartImportKey[] = ['code', 'qty'];

/** Header and one example row of a tab's template. */
export function cartTemplate(kind: RequisitionPurpose): string[][] {
  const keys = CART_IMPORT_COLUMNS[kind];
  return [keys.map((k) => CART_IMPORT_FIELDS[k].title), keys.map((k) => CART_IMPORT_FIELDS[k].example)];
}

/** A message key of the cart import (`cartImport.error.<id>`) with its values. */
export interface CartImportIssue {
  key: string;
  vars?: Record<string, string | number>;
}

export interface CartImportRow {
  /** Line of the table, 1 = header. */
  line: number;
  code: string;
  issues: CartImportIssue[];
  /** Set when the row has no issue. */
  entry?: CartEntry;
}

export interface CartImportContext {
  kind: RequisitionPurpose;
  lookup: (code: string) => NexacroItemInfo | null;
  processes: readonly string[];
  demandTypes: readonly string[];
}

export interface CartImportPreview {
  /** Required titles the header lacks: nothing is read then. */
  missing: string[];
  rows: CartImportRow[];
}

const norm = (s: string) => s.trim().toLowerCase();
const US_DAY = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

/** A day as YYYY-MM-DD: as the file reader gives it, or as Excel shows it (month/day/year). */
export function parseDay(value: string): string | null {
  const v = value.trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  const us = US_DAY.exec(v);
  const day = iso ?? (us ? `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}` : null);
  if (!day) return null;
  const d = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day ? null : day;
}

const CHEMICAL: Record<string, 'Y' | 'N'> = { y: 'Y', yes: 'Y', có: 'Y', n: 'N', no: 'N', không: 'N' };

function specOrderOf(value: string): QuoteSpec['specOrder'] | null {
  const v = norm(value);
  if (v.startsWith('standard')) return 'STANDARD';
  if (v.startsWith('special')) return 'SPECIAL';
  return null;
}

/** Reads one cell of a row by its column key; empty when the file has no such column. */
type Cell = (key: CartImportKey) => string;

/** Coded values: a value given must be one the app knows. */
function codedFields(cell: Cell, ctx: CartImportContext, issues: CartImportIssue[]): PrepLineFields {
  const pick = <T extends string>(key: CartImportKey, allowed: readonly T[]): T | undefined => {
    const v = cell(key).toUpperCase();
    if (!v) return undefined;
    if ((allowed as readonly string[]).includes(v)) return v as T;
    issues.push({ key: 'cartImport.error.unknownValue', vars: { column: CART_IMPORT_FIELDS[key].title, value: cell(key) } });
    return undefined;
  };
  return {
    processStep: pick('process', ctx.processes),
    demandType: pick('demandType', ctx.demandTypes),
    purchaseReason: pick('purchaseReason', PURCHASE_REASONS.map((r) => r.code)),
    quotePurpose: pick<QuotePurpose>('quotePurpose', QUOTE_PURPOSES),
  };
}

function dateFields(cell: Cell, issues: CartImportIssue[]): PrepLineFields {
  const day = (key: CartImportKey) => {
    const v = cell(key);
    if (!v) return undefined;
    const d = parseDay(v);
    if (!d) issues.push({ key: 'cartImport.error.date', vars: { column: CART_IMPORT_FIELDS[key].title, value: v } });
    return d ?? undefined;
  };
  return { neededBy: day('neededBy'), usageStart: day('usageStart'), usageEnd: day('usageEnd'), quoteDueDate: day('quoteDue') };
}

function specOf(cell: Cell, issues: CartImportIssue[]): QuoteSpec | undefined {
  const chem = cell('chemical');
  const order = cell('specOrder');
  const chemical = chem ? CHEMICAL[norm(chem)] : undefined;
  const specOrder = order ? specOrderOf(order) ?? undefined : undefined;
  if (chem && !chemical) issues.push({ key: 'cartImport.error.unknownValue', vars: { column: CART_IMPORT_FIELDS.chemical.title, value: chem } });
  if (order && !specOrder) issues.push({ key: 'cartImport.error.unknownValue', vars: { column: CART_IMPORT_FIELDS.specOrder.title, value: order } });
  const spec: QuoteSpec = {
    chemical,
    specOrder,
    viDescription: cell('viDescription') || undefined,
    drawingSubmitter: cell('drawingSubmitter') || undefined,
  };
  return Object.values(spec).some((v) => v !== undefined) ? spec : undefined;
}

function readRow(cell: Cell, line: number, ctx: CartImportContext): CartImportRow {
  const code = cell('code').toUpperCase();
  const issues: CartImportIssue[] = [];
  if (!code) issues.push({ key: 'cartImport.error.noCode' });
  else if (!ctx.lookup(code)) issues.push({ key: 'cartImport.error.unknownCode', vars: { code } });
  const quantity = Number(cell('qty').replace(',', '.'));
  if (!(quantity > 0)) issues.push({ key: 'cartImport.error.qty', vars: { value: cell('qty') } });
  const lines = cell('lines').split(/[,;]/).map((l) => l.trim()).filter(Boolean);
  const fields: PrepLineFields = {
    purpose: ctx.kind,
    ...codedFields(cell, ctx, issues),
    ...dateFields(cell, issues),
    machineLines: lines.length ? lines : undefined,
    machineName: cell('machine') || undefined,
    problemDescription: cell('problem') || undefined,
    currentSituation: cell('situation') || undefined,
    quoteSpec: specOf(cell, issues),
  };
  const entry: CartEntry | undefined = issues.length ? undefined : { itemCode: code, quantity, source: 'MANUAL', fields };
  return { line, code, issues, entry };
}

/** Each row of the table read for the tab; the header is found by the template's titles. */
export function previewCartImport(table: readonly (readonly string[])[], ctx: CartImportContext): CartImportPreview {
  const header = (table[0] ?? []).map(norm);
  const keys = CART_IMPORT_COLUMNS[ctx.kind];
  const index = new Map(keys.map((k) => [k, header.indexOf(norm(CART_IMPORT_FIELDS[k].title))]));
  const missing = REQUIRED_KEYS.filter((k) => (index.get(k) ?? -1) < 0).map((k) => CART_IMPORT_FIELDS[k].title);
  if (missing.length) return { missing, rows: [] };
  const rows: CartImportRow[] = [];
  table.slice(1).forEach((row, i) => {
    if (row.every((c) => !c.trim())) return;
    const cell: Cell = (key) => {
      const at = index.get(key) ?? -1;
      return at >= 0 ? (row[at] ?? '').trim() : '';
    };
    rows.push(readRow(cell, i + 2, ctx));
  });
  return { missing, rows };
}
