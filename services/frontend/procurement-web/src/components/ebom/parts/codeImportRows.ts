/**
 * Reading a code list of a process (Equipment parts › Parts › Import): each line a code, with the
 * process, the EMS columns (checked only), its production models, and its part group (the file's
 * "Sub category") with that group's category. The server files them in one save
 * (POST /api/v1/ebom/processes/{code}/import).
 */
import type { Translate } from '../../../i18n/translate';
import type { CodeImportLine, EbomItemInfo, PartCode, PartGroup } from '../../../types/ebom';
import { errorRowsTable } from '../../../utils/importErrors';

export const CODE_IMPORT_TEMPLATE: readonly (readonly string[])[] = [
  ['Qcode', 'Team', 'Process', 'Item Catalog Group', 'Item Description', 'Item Maker', 'Model Production', 'Category', 'Sub category'],
  ['QCAX00001', '', '', 'Q4.Block', '', '', 'Model A, Model B', 'Diaphragm', 'Lower Diaphragm'],
  ['QCAX00002', '', '', 'Q4.Vacuum', '', '', '', '', 'Vacuum Pad 1'],
];

type Field = 'item' | 'process' | 'catalog' | 'models' | 'category' | 'group';
/** Header starts, letters only and lower case ("Category (empty: …)" is the category). */
const HEADERS: readonly [Field, readonly string[]][] = [
  ['item', ['qcode', 'code']],
  ['process', ['process']],
  ['catalog', ['itemcataloggroup', 'cataloggroup']],
  ['models', ['modelproduction', 'model']],
  ['group', ['subcategory', 'partgroup']],
  ['category', ['category']],
];

export type CodeImportStatus = 'NEW' | 'UPDATE' | 'ERROR';

export interface CodeImportRow extends CodeImportLine {
  /** Line of the file, the header being line 1. */
  line: number;
  status: CodeImportStatus;
  errors: string[];
  warnings: string[];
}

export interface CodeImportContext {
  process: string;
  /** Details of the file's codes; `unknown`: codes neither the catalogue nor EMS has. */
  items: ReadonlyMap<string, EbomItemInfo>;
  unknown: ReadonlySet<string>;
  /** Production models of Settings › Models. */
  models: ReadonlySet<string>;
  /** Codes the process already has. */
  held: ReadonlySet<string>;
  t: Translate;
}

const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/** Column of each field in the header row; -1 when the file lacks it. */
export function codeImportColumns(header: readonly string[]): Record<Field, number> {
  const titles = header.map(letters);
  const out = {} as Record<Field, number>;
  const taken = new Set<number>();
  for (const [field, starts] of HEADERS) {
    const i = titles.findIndex((h, j) => !taken.has(j) && starts.some((s) => h.startsWith(s)));
    out[field] = i;
    if (i >= 0) taken.add(i);
  }
  return out;
}

export const splitModels = (cell: string): string[] => [...new Set(cell.split(/[,;\n]/).map((m) => m.trim()).filter(Boolean))];

function readRow(row: readonly string[], cols: Record<Field, number>) {
  const cell = (f: Field) => (cols[f] >= 0 ? (row[cols[f]] ?? '').trim() : '');
  return { item: cell('item').toUpperCase(), process: cell('process').toUpperCase(), catalog: cell('catalog'), models: splitModels(cell('models')), category: cell('category'), group: cell('group') };
}

type Read = ReturnType<typeof readRow>;

function rowProblems(r: Read, ctx: CodeImportContext): { errors: string[]; warnings: string[] } {
  const { t } = ctx;
  const errors: string[] = [];
  const warnings: string[] = [];
  const info = ctx.items.get(r.item);
  if (!r.item) errors.push(t('ebomParts.import.noCode'));
  else if (ctx.unknown.has(r.item)) errors.push(t('ebomParts.import.unknownCode', { code: r.item }));
  if (r.process && r.process !== ctx.process.toUpperCase()) errors.push(t('ebomParts.import.otherProcess', { process: r.process }));
  r.models.filter((m) => !ctx.models.has(m)).forEach((model) => errors.push(t('ebomParts.import.unknownModel', { model })));
  if (r.category && !r.group) warnings.push(t('ebomParts.import.categoryNoGroup'));
  if (info && r.catalog && info.catalog_group && r.catalog.toLowerCase() !== info.catalog_group.toLowerCase()) {
    warnings.push(t('ebomParts.import.catalogDiffers', { ems: info.catalog_group }));
  }
  if (info?.stop_po || info?.disuse) warnings.push(t('ebomParts.import.stopped'));
  return { errors, warnings };
}

/** A code given two part groups, or a part group given two categories, in the file. */
function crossProblems(rows: readonly CodeImportRow[], t: Translate): void {
  const groupOf = new Map<string, string>();
  const categoryOf = new Map<string, string>();
  for (const r of rows) {
    if (!r.group) continue;
    const group = groupOf.get(r.item);
    if (group && group.toLowerCase() !== r.group.toLowerCase()) r.errors.push(t('ebomParts.import.twoGroups', { a: group, b: r.group }));
    else groupOf.set(r.item, r.group);
    const key = r.group.toLowerCase();
    const category = categoryOf.get(key);
    if (r.category && category && category.toLowerCase() !== r.category.toLowerCase()) r.errors.push(t('ebomParts.import.twoCategories', { group: r.group, a: category, b: r.category }));
    else if (r.category) categoryOf.set(key, r.category);
  }
}

/** The rows of the table (header first), checked; blank rows are skipped. */
export function previewCodeImport(table: readonly (readonly string[])[], ctx: CodeImportContext): CodeImportRow[] {
  if (table.length < 2) return [];
  const cols = codeImportColumns(table[0]);
  const rows: CodeImportRow[] = [];
  table.slice(1).forEach((cells, i) => {
    if (cells.every((c) => !c.trim())) return;
    const r = readRow(cells, cols);
    const { errors, warnings } = rowProblems(r, ctx);
    rows.push({ line: i + 2, item: r.item, group: r.group, category: r.group ? r.category : '', models: r.models, status: 'NEW', errors, warnings });
  });
  crossProblems(rows, ctx.t);
  return rows.map((r) => ({ ...r, status: r.errors.length ? 'ERROR' : ctx.held.has(r.item) ? 'UPDATE' : 'NEW' }));
}

/** The codes of the table, to look up before the check. */
export function codesOf(table: readonly (readonly string[])[]): string[] {
  if (table.length < 2) return [];
  const col = codeImportColumns(table[0]).item;
  return col < 0 ? [] : [...new Set(table.slice(1).map((r) => (r[col] ?? '').trim().toUpperCase()).filter(Boolean))].sort();
}

export const importLines = (rows: readonly CodeImportRow[]): CodeImportLine[] =>
  rows.filter((r) => r.status !== 'ERROR').map(({ item, group, category, models }) => ({ item, group, category, models }));

export function codeImportErrorRows(table: readonly (readonly string[])[], rows: readonly CodeImportRow[]): string[][] {
  return errorRowsTable(table, new Map(rows.filter((r) => r.errors.length).map((r) => [r.line, r.errors])));
}

/** The codes in use in the template's columns: exported, changed and imported again as they are. */
export function exportCodeRows(process: string, codes: readonly PartCode[], groups: readonly PartGroup[]): string[][] {
  const byId = new Map(groups.map((g) => [g.id, g]));
  return [[...CODE_IMPORT_TEMPLATE[0]], ...codes.map((c) => {
    const group = c.part_group_id === null ? undefined : byId.get(c.part_group_id);
    return [c.item, '', process, c.catalog_group, c.desc, c.maker, c.models.join(', '), group?.category ?? '', group?.name ?? ''];
  })];
}
