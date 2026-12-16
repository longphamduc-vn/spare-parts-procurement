/**
 * Export the Appraisal list to Excel for offline Cost team review,
 * and parse Cost's returned sheet (.xlsx or pasted TSV) back into COST_DECISION calls.
 *
 * Columns exported (first 11 are context; last 4 are filled by Cost team):
 *   REQ | Q-Code | Part Name | Team | Process | Qty | Unit | Unit Price | Amount | Requestor | Reason Group
 *   | Cost Decision | Agreed Unit Price | Cost Reviewer | Cost Feedback
 */
import type { RequisitionItem, StageOutcome } from '../types/requisition';
import { stageOf } from './review';
import type { XlsxCell } from './xlsx';

export const COST_EXPORT_HEADERS = [
  'REQ',
  'Q-Code',
  'Part Name',
  'Team',
  'Process',
  'Qty',
  'Unit',
  'Unit Price',
  'Amount',
  'Requestor',
  'Reason Group',
  'Cost Decision',
  'Agreed Unit Price',
  'Cost Reviewer',
  'Cost Feedback',
] as const;

export const COST_TEMPLATE_HEADERS = [
  'REQ',
  'Cost Decision',
  'Agreed Unit Price',
  'Cost Reviewer',
  'Cost Feedback',
] as const;

export function buildCostExportRows(reqs: readonly RequisitionItem[]): XlsxCell[][] {
  const rows: XlsxCell[][] = [[...COST_EXPORT_HEADERS]];
  for (const r of reqs) {
    const qty = r.approvedQuantity ?? r.quantity;
    const amt = Math.round(qty * (r.estimatedPrice || 0) * 100) / 100;
    const cd = r.costDecision;
    rows.push([
      r.code,
      r.itemCode ?? '',
      r.customName || r.title,
      r.department || r.team || '',
      r.processStep ?? '',
      qty,
      r.unit,
      r.estimatedPrice || 0,
      amt,
      r.requestorName || r.requestedBy || '',
      r.reasonGroup ?? '',
      cd?.outcome ?? '',
      cd?.unitPrice ?? '',
      cd?.by ?? '',
      cd?.note ?? '',
    ]);
  }
  return rows;
}

export interface ParsedCostRow {
  rowNumber: number;
  code: string;
  req: RequisitionItem | null;
  outcome: StageOutcome | null;
  unitPrice?: number;
  reviewer: string;
  feedback: string;
  errors: string[];
  raw: string[];
}

const normHeader = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');

function parseOutcome(raw: string): StageOutcome | null {
  const v = raw.trim().toUpperCase();
  if (!v) return null;
  if (['APPROVE', 'APPROVED', 'OK', 'PASS', 'DUYET', 'ĐỒNG Ý'].includes(v)) return 'APPROVE';
  if (['CHANGES', 'CHANGE', 'FEEDBACK', 'REVISE', 'FIX', 'SỬA', 'YÊU CẦU SỬA', 'PHẢN HỒI'].includes(v)) return 'CHANGES';
  if (['REJECT', 'REJECTED', 'DENY', 'NO', 'TỪ CHỐI'].includes(v)) return 'REJECT';
  return null;
}

function findCol(headers: string[], aliases: string[]): number {
  return headers.findIndex((h) => aliases.includes(h));
}

export function parseCostFeedback(text: string, reqs: readonly RequisitionItem[]): ParsedCostRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.split('\t').map((c) => c.trim()))
    .filter((cells) => cells.some((c) => c.length > 0));
  if (lines.length === 0) return [];

  const normHeaders = lines[0].map(normHeader);
  const hasHeader = normHeaders.some((h) => ['req', 'code', 'requisition', 'costdecision', 'decision'].includes(h));

  const codeCol = hasHeader ? findCol(normHeaders, ['req', 'code', 'requisition', 'reqcode', 'madon']) : 0;
  const decisionCol = hasHeader ? findCol(normHeaders, ['costdecision', 'decision', 'outcome', 'result', 'ketqua']) : 1;
  const priceCol = hasHeader ? findCol(normHeaders, ['agreedunitprice', 'unitprice', 'price', 'gia']) : 2;
  const reviewerCol = hasHeader ? findCol(normHeaders, ['costreviewer', 'reviewer', 'by', 'costby', 'nguoithamdinh']) : 3;
  const feedbackCol = hasHeader ? findCol(normHeaders, ['costfeedback', 'feedback', 'note', 'comment', 'reason', 'phanhoi']) : 4;

  const dataLines = hasHeader ? lines.slice(1) : lines;
  const byCode = new Map<string, RequisitionItem>();
  for (const r of reqs) byCode.set(r.code.trim().toUpperCase(), r);

  const out: ParsedCostRow[] = [];
  dataLines.forEach((cells, idx) => {
    const code = (codeCol >= 0 ? cells[codeCol] : '') ?? '';
    const decisionRaw = (decisionCol >= 0 ? cells[decisionCol] : '') ?? '';
    const priceRaw = (priceCol >= 0 ? cells[priceCol] : '') ?? '';
    const reviewer = (reviewerCol >= 0 ? cells[reviewerCol] : '') ?? '';
    const feedback = (feedbackCol >= 0 ? cells[feedbackCol] : '') ?? '';

    // Skip rows where Cost hasn't filled in any decision yet.
    if (!code && !decisionRaw && !feedback) return;
    if (!decisionRaw && !feedback && !priceRaw) return;

    const errors: string[] = [];
    const req = code ? (byCode.get(code.toUpperCase()) ?? null) : null;
    if (!code) errors.push('Missing REQ code');
    else if (!req) errors.push(`REQ not found: ${code}`);
    else if (stageOf(req) !== 'COST') errors.push(`Not at Cost review stage (current: ${stageOf(req)})`);

    const outcome = parseOutcome(decisionRaw);
    if (!outcome) errors.push(`Invalid Cost Decision "${decisionRaw}" (use APPROVE / CHANGES / REJECT)`);

    let unitPrice: number | undefined;
    if (priceRaw) {
      const cleaned = priceRaw.replace(/[$,\s]/g, '');
      const num = Number(cleaned);
      if (!Number.isFinite(num) || num <= 0) errors.push(`Invalid Unit Price "${priceRaw}"`);
      else unitPrice = num;
    }

    if (outcome && outcome !== 'APPROVE' && !feedback) {
      errors.push('Feedback is required for CHANGES or REJECT');
    }

    out.push({
      rowNumber: idx + (hasHeader ? 2 : 1),
      code,
      req,
      outcome,
      unitPrice,
      reviewer: reviewer || 'Cost team',
      feedback,
      errors,
      raw: cells,
    });
  });

  return out;
}
