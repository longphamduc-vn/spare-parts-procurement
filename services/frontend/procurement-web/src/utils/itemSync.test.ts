import { describe, expect, it } from 'vitest';
import type { ItemCategory, ItemSyncStatus } from '../services/itemsApi';
import { ApiError } from '../services/procurementApi';
import { formatSyncTime, isStale, itemErrorText, syncProgressPercent } from './itemSync';

const baseStatus = (patch: Partial<ItemSyncStatus> = {}): ItemSyncStatus => ({
  running: true,
  phase: 'items',
  categories_total: 661,
  categories_done: 412,
  categories_failed: 0,
  current_category: 'QBAB0201',
  items_upserted: 380000,
  started_at: '2026-12-07T09:00:00Z',
  finished_at: null,
  last_error: '',
  ...patch,
});

const category = (patch: Partial<ItemCategory> = {}): ItemCategory => ({
  code: 'QCAT01',
  description: 'Q4.Coolant',
  item_count: 2,
  last_synced_at: '2026-12-07T09:00:00Z',
  last_error: '',
  maybe_truncated: false,
  ...patch,
});

/** Echoes the fallback with its parameters, like the real `t` without a translation. */
const t = (_key: string, fallback: string, params: Record<string, string> = {}) =>
  fallback.replace(/{{(\w+)}}/g, (_m, name: string) => params[name] ?? '');

describe('itemSync helpers', () => {
  it('computes progress and caps it at 100', () => {
    expect(syncProgressPercent(baseStatus())).toBe(62);
    expect(syncProgressPercent(baseStatus({ phase: 'categories', categories_total: 0 }))).toBe(0);
    expect(syncProgressPercent(baseStatus({ running: false, categories_total: 10, categories_done: 8, categories_failed: 2 }))).toBe(100);
  });

  it('calls a category stale when never crawled, failed or older than the limit', () => {
    const now = Date.parse('2026-12-08T08:00:00Z');
    expect(isStale(category(), 24, now)).toBe(false);
    expect(isStale(category(), 12, now)).toBe(true);
    expect(isStale(category({ last_synced_at: null }), 24, now)).toBe(true);
    expect(isStale(category({ last_error: 'EMS failed' }), 24, now)).toBe(true);
  });

  it('gives the text of an error by its code', () => {
    expect(itemErrorText(t, new ApiError(409, 'NO_CATEGORIES', 'Load the category list from EMS first.'))).toContain('step 1');
    expect(itemErrorText(t, new ApiError(0, 'NETWORK', '', true))).toBe('procurement-api does not answer.');
    expect(itemErrorText(t, new ApiError(500, 'BOOM', 'it broke'))).toBe('The server refused (BOOM): it broke');
  });

  it('formats timestamps or returns dash when empty', () => {
    expect(formatSyncTime(null)).toBe('—');
    expect(formatSyncTime('2026-12-07T09:05:00Z')).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });
});
