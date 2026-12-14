import { describe, expect, it } from 'vitest';
import { ACTIVE_POLL_MS, IDLE_POLL_MS, RUN_STATUSES, isRunActive, pollMsFor, runStatusKey, runStatusVariant } from './runStatus';
import { translations } from '../i18n/translations';

describe('runStatus', () => {
  it('gives each status its colour', () => {
    expect(runStatusVariant('running')).toBe('blue');
    expect(runStatusVariant('waiting_approval')).toBe('warning');
    expect(runStatusVariant('success')).toBe('success');
    expect(runStatusVariant('failed')).toBe('danger');
    expect(runStatusVariant('cancelled')).toBe('neutral');
    expect(runStatusVariant('something new')).toBe('neutral');
  });

  it('has a label for every status in both languages', () => {
    for (const s of [...RUN_STATUSES, 'skipped']) {
      const key = runStatusKey(s).split('.')[2];
      expect(translations.en.ops.status[key as keyof typeof translations.en.ops.status]).toBeTruthy();
      expect(translations.vi.ops.status[key as keyof typeof translations.vi.ops.status]).toBeTruthy();
    }
  });

  it('polls fast only while a run moves', () => {
    expect(pollMsFor('running')).toBe(ACTIVE_POLL_MS);
    expect(pollMsFor('pending')).toBe(ACTIVE_POLL_MS);
    expect(pollMsFor('waiting_approval')).toBe(IDLE_POLL_MS);
    expect(pollMsFor(undefined)).toBe(IDLE_POLL_MS);
    expect(isRunActive('waiting_approval') && !isRunActive('success')).toBe(true);
  });
});
