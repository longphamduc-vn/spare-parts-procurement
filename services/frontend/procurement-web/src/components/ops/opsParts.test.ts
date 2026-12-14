import { describe, expect, it } from 'vitest';
import { translator } from '../../i18n/translate';
import { outputSummary } from './DagVisualizer';
import { filterLogLines, logLineClass } from './LogConsole';
import { runDurationMs } from './RunHeader';

const t = translator('en');

describe('ops parts', () => {
  it('sums up step outputs', () => {
    expect(outputSummary(undefined, t)).toBeNull();
    expect(outputSummary([1, 2, 3], t)).toBe('3 items');
    expect(outputSummary({ rows: [{ a: 1 }, { a: 2 }] }, t)).toBe('2 rows');
    expect(outputSummary({ a: 1, b: 2 }, t)).toBe('2 keys');
  });

  it('filters log lines by level and text', () => {
    const logs = '[INFO] start\n[ERROR] boom\n\n[INFO] Done';
    expect(filterLogLines(logs, 'ALL', '')).toHaveLength(3);
    expect(filterLogLines(logs, 'ERROR', '')).toEqual(['[ERROR] boom']);
    expect(filterLogLines(logs, 'INFO', 'done')).toEqual(['[INFO] Done']);
    expect(logLineClass('[ERROR] boom')).toContain('rose');
    expect(logLineClass('[INFO] start')).toBe('');
  });

  it('measures a run only once it ended', () => {
    expect(runDurationMs({ started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:00:01.5Z' })).toBe(1500);
    expect(runDurationMs({ started_at: '2026-01-01T00:00:00Z', completed_at: null })).toBeNull();
  });
});
