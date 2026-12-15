/**
 * EMS PO tracking on procurement-api (`/api/v1/ems-po`, docs/plans/ems-po-tracking-plan.md).
 * The server loads EMS in month blocks per source; these calls read what it stored and drive the sync.
 */
import { request } from './procurementApi';

/** po: normal PO lines (PRV); emergency: emergency POs; issue: issue history (the real price). */
export type EmsSource = 'po' | 'emergency' | 'issue';
export const EMS_SOURCES: readonly EmsSource[] = ['po', 'emergency', 'issue'];

export interface EmsSyncBlock {
  source: EmsSource;
  /** YYYY-MM */
  month: string;
  ok: boolean;
  rows: number;
  /** PO lines of that month still open (0 for the issue history). */
  open_lines: number;
  error: string;
  seconds: number;
  loaded_at: string;
}

export interface EmsSyncRun {
  id: number;
  trigger: string;
  started_by: string;
  started_at: string;
  finished_at: string | null;
  blocks_done: number;
  blocks_failed: number;
  lines_new: number;
  lines_changed: number;
  lines_closed: number;
  error: string;
}

export interface EmsSyncStatus {
  running: boolean;
  trigger: string;
  run_id: number | null;
  blocks_total: number;
  blocks_done: number;
  blocks_failed: number;
  /** The block being loaded, e.g. "po 2026-01". */
  current: string;
  started_at: string | null;
  finished_at: string | null;
  last_error: string;
  lines_new: number;
  lines_changed: number;
  lines_closed: number;
}

export interface EmsSyncSettings {
  enabled: boolean;
  /** ISO weekdays, 1 = Monday. */
  weekdays: number[];
  /** Local times HH:MM. */
  times: string[];
  reload_months: number;
  first_month: string;
  interval_seconds: number;
  max_consecutive_errors: number;
}

export interface EmsSyncConfig {
  settings: EmsSyncSettings;
  /** Send it back when saving; null: never saved. */
  version: number | null;
  updated_by: string;
}

export interface EmsSyncOverview {
  status: EmsSyncStatus;
  config: EmsSyncConfig;
  blocks: EmsSyncBlock[];
  runs: EmsSyncRun[];
}

/** schedule: what a scheduled run reads; backfill: blocks not loaded yet, newest first; months: the given blocks. */
export type EmsSyncTrigger = 'schedule' | 'backfill' | 'months';

export const emsPoApi = {
  overview: (token: string) => request<EmsSyncOverview>('/api/v1/ems-po/sync', { token }),
  saveSettings: (token: string, version: number | null, settings: EmsSyncSettings) =>
    request<EmsSyncConfig>('/api/v1/ems-po/sync/settings', { method: 'PUT', token, body: { version, settings } }),
  start: (token: string, trigger: EmsSyncTrigger, blocks: { source: EmsSource; month: string }[] = []) =>
    request<EmsSyncStatus>('/api/v1/ems-po/sync/start', { method: 'POST', token, body: { trigger, blocks } }),
  stop: (token: string) => request<EmsSyncStatus>('/api/v1/ems-po/sync/stop', { method: 'POST', token }),
};
