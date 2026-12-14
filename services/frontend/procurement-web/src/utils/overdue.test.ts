import { describe, expect, it } from 'vitest';
import type { RequisitionItem } from '../types';
import { DEFAULT_OVERDUE_POLICY, overdueAlerts } from './overdue';

const NOW = new Date('2026-12-11T12:00:00Z').getTime();
const req = (id: string, extra: Partial<RequisitionItem>): RequisitionItem =>
  ({ id, code: id, title: 'Sensor', status: 'SUBMITTED', createdAt: '2026-12-11T11:00:00Z', requestorEmployeeId: 'E1', ...extra }) as RequisitionItem;

describe('overdueAlerts', () => {
  const list = [
    req('R1', { createdAt: '2026-12-09T12:00:00Z' }), // 48 h waiting for the LEC
    req('R2', {}), // 1 h: fine
    req('R3', {
      status: 'FEEDBACK_PENDING',
      reviewHistory: [{ id: 'e', action: 'REQUEST_INFO', by: 'L', byEmployeeId: 'L1', role: 'REVIEWER', at: '2026-12-08T12:00:00Z' }],
    } as Partial<RequisitionItem>),
    req('R4', { status: 'ORDERED', eta: '2026-12-05' }),
    req('R5', { status: 'APPROVED', createdAt: '2026-12-10T12:00:00Z' }), // 1 day < 7
  ];

  it('warns about steps waiting past the thresholds', () => {
    const alerts = overdueAlerts(list, DEFAULT_OVERDUE_POLICY, NOW);
    expect(alerts.map((a) => [a.requisitionId, a.kind])).toEqual([
      ['R4', 'ETA'],
      ['R3', 'FEEDBACK'],
      ['R1', 'LEC_REVIEW'],
    ]);
  });

  it('shows each person what they must act on', () => {
    expect(overdueAlerts(list, DEFAULT_OVERDUE_POLICY, NOW, { lec: true }).map((a) => a.kind)).toEqual(['ETA', 'LEC_REVIEW']);
    expect(overdueAlerts(list, DEFAULT_OVERDUE_POLICY, NOW, { lec: false, requestorEmployeeId: 'E1' }).map((a) => a.kind)).toEqual([
      'ETA',
      'FEEDBACK',
    ]);
    expect(overdueAlerts(list, { ...DEFAULT_OVERDUE_POLICY, lecReviewHours: 0 }, NOW, { lec: true }).map((a) => a.kind)).toEqual(['ETA']);
  });
});
