import { describe, expect, it } from 'vitest';
import { ACTIVE_CODE_RESEND_DAYS, resendFrom } from './StopPoBlock';

describe('Active Code request resend', () => {
  const sent = '2026-12-01T08:00:00.000Z';
  const day = 86_400_000;

  it('waits the set days after a request, then allows sending again', () => {
    const at = Date.parse(sent);
    expect(resendFrom(sent, at + day)).toBe('2026-12-04');
    expect(resendFrom(sent, at + ACTIVE_CODE_RESEND_DAYS * day)).toBeUndefined();
  });

  it('never blocks on a request without a date', () => {
    expect(resendFrom('')).toBeUndefined();
  });
});
