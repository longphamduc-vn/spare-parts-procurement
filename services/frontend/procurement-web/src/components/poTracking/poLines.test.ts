import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS, PAGE_SIZE, formatQty, queryOf } from './poLines';

describe('poLines', () => {
  it('asks the server for the open lines not set aside by default', () => {
    expect(queryOf(DEFAULT_FILTERS, 0)).toEqual({ open_only: true, ignored: false, emergency: undefined, month: undefined, q: undefined, limit: PAGE_SIZE, offset: 0 });
  });

  it('turns each view, the source, a month and the search into the query', () => {
    expect(queryOf({ view: 'action', source: 'emergency', month: '2026-01', q: ' PA-1 ' }, 200)).toEqual({
      status: 'REJECTED', ignored: false, emergency: true, month: '2026-01', q: 'PA-1', limit: PAGE_SIZE, offset: 200,
    });
    expect(queryOf({ ...DEFAULT_FILTERS, view: 'aside', source: 'po', month: '2026-1' }, 0)).toMatchObject({ ignored: true, emergency: false, month: undefined });
    expect(queryOf({ ...DEFAULT_FILTERS, view: 'all' }, 0)).not.toHaveProperty('open_only');
  });

  it('shows whole quantities without decimals', () => {
    expect([formatQty(4), formatQty(2.5), formatQty(null)]).toEqual(['4', '2.50', '—']);
  });
});
