/**
 * Pure helpers for Settings > Master data > Items: crawl progress, staleness, times and the text of
 * an API error (translated by its code).
 */
import type { ItemCategory, ItemSyncStatus } from '../services/itemsApi';
import { ApiError } from '../services/procurementApi';

type Translate = (key: string, fallback: string, params?: Record<string, string>) => string;

export function syncProgressPercent(status: ItemSyncStatus): number {
  if (status.categories_total <= 0) return status.running ? 0 : 100;
  const processed = status.categories_done + status.categories_failed;
  return Math.min(100, Math.max(0, Math.round((processed / status.categories_total) * 100)));
}

/** A category is stale when it was never crawled, failed last time, or is older than `staleHours`. */
export function isStale(category: ItemCategory, staleHours: number, now: number = Date.now()): boolean {
  if (!category.last_synced_at || category.last_error) return true;
  const at = new Date(category.last_synced_at).getTime();
  return Number.isNaN(at) || now - at > staleHours * 3_600_000;
}

export function formatSyncTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const ERROR_TEXT: Record<string, string> = {
  SYNC_ALREADY_RUNNING: 'A crawl is already running; wait for it or stop it first.',
  NO_CATEGORIES: 'Load the category list from EMS first (step 1).',
  NO_CATEGORY_CHOSEN: 'Tick at least one category to crawl.',
  CONFIG_CHANGED: 'Someone saved the crawl settings since you opened them; they were read again.',
  CONFIG_INVALID: 'A value is out of range; check the limits next to each field.',
  OPSFLOW_UNAVAILABLE: 'ops-workflow does not answer; EMS cannot be reached.',
  PERMISSION_DENIED: 'Your role may not do this.',
};

/** The translated text of an error from procurement-api, by its stable code. */
export function itemErrorText(t: Translate, err: unknown): string {
  if (err instanceof ApiError) {
    if (err.network) return t('items.errors.network', 'procurement-api does not answer.');
    const known = ERROR_TEXT[err.code];
    if (known) return t(`items.errors.${err.code}`, known);
    return t('items.errors.other', 'The server refused ({{code}}): {{message}}', {
      code: err.code,
      message: err.message,
    });
  }
  return t('items.errors.other', 'The server refused ({{code}}): {{message}}', {
    code: 'ERROR',
    message: String(err),
  });
}
