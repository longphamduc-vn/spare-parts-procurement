import { describe, expect, it } from 'vitest';
import type { EmsSyncBlock } from '../../../../services/emsPoApi';
import { buildYears, cellState, countStates } from './monthGrid';

const block = (over: Partial<EmsSyncBlock>): EmsSyncBlock => ({
  source: 'po', month: '2026-01', ok: true, rows: 10, open_lines: 0, error: '', seconds: 1, loaded_at: '2026-12-15T00:00:00Z', ...over,
});

describe('monthGrid', () => {
  it('tells missing, open, done and failed months apart', () => {
    expect(cellState(undefined)).toBe('missing');
    expect(cellState(block({ ok: false, error: 'EMS_TIMEOUT' }))).toBe('failed');
    expect(cellState(block({ open_lines: 3 }))).toBe('open');
    expect(cellState(block({}))).toBe('done');
  });

  it('lays out the months from the first one to the current one, newest year first', () => {
    const blocks = [
      block({ month: '2026-02', open_lines: 2 }),
      block({ month: '2025-12' }),
      block({ month: '2025-12', source: 'issue', ok: false }),
    ];
    const rows = buildYears(blocks, 'po', '2025-11', '2026-03');
    expect(rows.map((r) => r.year)).toEqual([2026, 2025]);
    expect(rows[0].cells.slice(0, 4).map((c) => c?.state ?? null)).toEqual(['missing', 'open', 'missing', null]);
    expect(rows[1].cells[9]).toBeNull();
    expect(rows[1].cells[11]?.state).toBe('done');
    expect(countStates(rows)).toEqual({ missing: 3, open: 1, done: 1, failed: 0 });
  });

  it('gives no row for a first month after the current one', () => {
    expect(buildYears([], 'po', '2027-01', '2026-12')).toEqual([]);
  });
});
