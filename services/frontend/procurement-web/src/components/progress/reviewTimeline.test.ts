import { describe, expect, it } from 'vitest';
import { translator } from '../../i18n/translate';
import type { RequisitionFeedback, RequisitionItem, ReviewEvent } from '../../types/requisition';
import { lastAskOf, rejectionReasonOf, timelineOf } from './reviewTimeline';

const event = (id: string, at: string, o: Partial<ReviewEvent>) => ({ id, at, by: 'LEC', byEmployeeId: 'e1', role: 'REVIEWER', action: 'COMMENT', ...o }) as ReviewEvent;
const feedback = (id: string, timestamp: string, o: Partial<RequisitionFeedback>) => ({ id, timestamp, author: 'Old LEC', message: '', ...o }) as RequisitionFeedback;
const req = (o: Partial<RequisitionItem>) => ({ id: 'r1', code: 'R1', status: 'FEEDBACK_PENDING', ...o }) as RequisitionItem;

describe('review timeline', () => {
  it('takes the newer of the last history question and the last feedback question', () => {
    const r = req({
      reviewHistory: [event('h1', '2026-01-02T00:00', { action: 'REQUEST_INFO', note: 'qty?', fields: ['quantity'] })],
      feedbacks: [feedback('f1', '2026-01-01T00:00', { actionTaken: 'REQUEST_INFO', message: 'old' })],
      infoRequestedFields: ['emNo'],
    });
    expect(lastAskOf(r)).toMatchObject({ by: 'LEC', note: 'qty?', fields: ['quantity'] });
    expect(lastAskOf({ ...r, reviewHistory: [] })).toMatchObject({ by: 'Old LEC', note: 'old', fields: ['emNo'] });
  });

  it('gives the rejection reason only for a rejected request', () => {
    const history = [event('h1', '2026-01-02T00:00', { action: 'REJECT', note: 'not needed' })];
    expect(rejectionReasonOf(req({ status: 'REJECTED', reviewHistory: history }))).toBe('not needed');
    expect(rejectionReasonOf(req({ reviewHistory: history }))).toBeUndefined();
  });

  it('merges history and feedbacks oldest first, without feedbacks copied from the history', () => {
    const r = req({
      reviewHistory: [event('h1', '2026-01-03T00:00', { note: 'later' })],
      feedbacks: [feedback('fb-h1', '2026-01-03T00:00', { message: 'copy' }), feedback('f2', '2026-01-01T00:00', { message: 'first' })],
    });
    expect(timelineOf(r, translator('en')).map((e) => e.note)).toEqual(['first', 'later']);
  });
});
