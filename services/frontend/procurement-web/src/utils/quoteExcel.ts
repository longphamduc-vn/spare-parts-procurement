import type { RequisitionItem } from '../types/requisition';
import { isQuoteOnly, quotedPriceOf } from './requisitionPurpose';

export const QUOTE_EXCEL_HEADERS = [
  'Requisition Code',
  'Q-Code',
  'Description',
  'Expected Qty',
  'Team',
  'Process',
  'Status',
  'Quoted Unit Price',
  'Currency',
  'Note',
  'Quote Purpose',
  'Price Needed By',
] as const;

export const QUOTE_EXCEL_HINTS: Record<number, string> = {
  0: 'Read-only (requisition code).',
  1: 'Read-only (Q-Code).',
  2: 'Read-only (item description).',
  3: 'Read-only (expected quantity).',
  4: 'Read-only (team).',
  5: 'Read-only (process).',
  6: 'Read-only (current status).',
  7: 'Editable: quoted unit price (> 0).',
  8: 'Optional currency (default USD).',
  9: 'Optional note from purchaser.',
  10: 'Read-only (why the price is asked for).',
  11: 'Read-only (the day the price is needed by).',
};

/** Export quote-only requisitions in standard Title Case .xlsx layout. */
export function buildQuoteExportRows(requisitions: readonly RequisitionItem[]): string[][] {
  const rows = requisitions.filter(isQuoteOnly).map((r) => [
    r.code,
    r.itemCode ?? '',
    r.title,
    String(r.quantity),
    r.department || r.team || '',
    r.processStep ?? '',
    r.status,
    quotedPriceOf(r) !== undefined ? String(quotedPriceOf(r)) : '',
    r.currency || 'USD',
    '',
    r.quotePurpose ?? '',
    r.quoteDueDate ?? '',
  ]);
  return [[...QUOTE_EXCEL_HEADERS], ...rows];
}

export interface ParsedQuoteRow {
  lineNo: number;
  requisitionCode: string;
  itemCode: string;
  unitPrice: number | null;
  currency: string;
  note: string;
  error?: 'MISSING_CODE' | 'INVALID_PRICE' | 'DUPLICATE';
}

/** Parse pasted TSV/CSV rows from the exported quote workbook into validated updates. */
export function parseQuoteImport(text: string): ParsedQuoteRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const seen = new Set<string>();
  const startIdx = /requisition code|mã yêu cầu/i.test(lines[0]) ? 1 : 0;
  const out: ParsedQuoteRow[] = [];

  for (let i = startIdx; i < lines.length; i += 1) {
    const cols = lines[i].split('\t').map((c) => c.trim());
    const requisitionCode = (cols[0] ?? '').toUpperCase();
    const itemCode = (cols[1] ?? '').toUpperCase();
    const priceRaw = cols[7] ?? cols[2] ?? '';
    const currency = (cols[8] || 'USD').toUpperCase();
    const note = cols[9] ?? '';

    let error: ParsedQuoteRow['error'];
    let unitPrice: number | null = null;
    if (!requisitionCode) {
      error = 'MISSING_CODE';
    } else if (seen.has(requisitionCode)) {
      error = 'DUPLICATE';
    } else {
      seen.add(requisitionCode);
      const parsed = Number(priceRaw.replace(/,/g, ''));
      if (!priceRaw || !Number.isFinite(parsed) || parsed <= 0) {
        error = 'INVALID_PRICE';
      } else {
        unitPrice = parsed;
      }
    }
    out.push({ lineNo: i + 1, requisitionCode, itemCode, unitPrice, currency, note, error });
  }
  return out;
}
