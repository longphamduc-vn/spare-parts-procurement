import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../types/requisition';
import { buildCostExportRows, parseCostFeedback } from './costFeedback';

const makeReq = (overrides: Partial<RequisitionItem>): RequisitionItem =>
  ({
    id: 'r1',
    code: 'REQ-2026-001',
    title: 'Sensor',
    itemCode: 'QCAD0001',
    quantity: 2,
    unit: 'EA',
    estimatedPrice: 100,
    status: 'UNDER_REVIEW',
    reviewStage: 'COST',
    requestedBy: 'An',
    department: 'Team 1',
    processStep: 'POL',
    ...overrides,
  }) as RequisitionItem;

describe('costFeedback', () => {
  it('exports appraisal rows with headers and Cost input columns', () => {
    const rows = buildCostExportRows([makeReq({})]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Cost Decision');
    expect(rows[0]).toContain('Cost Feedback');
    expect(rows[1][0]).toBe('REQ-2026-001');
    expect(rows[1][8]).toBe(200);
  });

  it('parses valid APPROVE / CHANGES / REJECT rows and skips blank decision rows', () => {
    const reqs = [
      makeReq({ id: '1', code: 'REQ-2026-001' }),
      makeReq({ id: '2', code: 'REQ-2026-002' }),
      makeReq({ id: '3', code: 'REQ-2026-003' }),
    ];
    const tsv = [
      'REQ\tCost Decision\tAgreed Unit Price\tCost Reviewer\tCost Feedback',
      'REQ-2026-001\tAPPROVE\t95\tMinh Cost\tAgreed price',
      'REQ-2026-002\tCHANGES\t\tMinh Cost\tPlease clarify qty',
      'REQ-2026-003\t\t\t\t',
    ].join('\n');
    const parsed = parseCostFeedback(tsv, reqs);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].errors).toEqual([]);
    expect(parsed[0].outcome).toBe('APPROVE');
    expect(parsed[0].unitPrice).toBe(95);
    expect(parsed[1].errors).toEqual([]);
    expect(parsed[1].outcome).toBe('CHANGES');
    expect(parsed[1].feedback).toBe('Please clarify qty');
  });

  it('flags missing feedback for CHANGES/REJECT and non-COST stage rows', () => {
    const reqs = [
      makeReq({ id: '1', code: 'REQ-2026-001', reviewStage: 'COST' }),
      makeReq({ id: '2', code: 'REQ-2026-002', reviewStage: 'LEC' }),
    ];
    const tsv = [
      'REQ\tCost Decision\tAgreed Unit Price\tCost Reviewer\tCost Feedback',
      'REQ-2026-001\tREJECT\t\tMinh\t',
      'REQ-2026-002\tAPPROVE\t\tMinh\tOK',
    ].join('\n');
    const parsed = parseCostFeedback(tsv, reqs);
    expect(parsed[0].errors).toContain('Feedback is required for CHANGES or REJECT');
    expect(parsed[1].errors[0]).toContain('Not at Cost review stage');
  });
});
