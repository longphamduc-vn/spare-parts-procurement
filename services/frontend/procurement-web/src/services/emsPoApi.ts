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
  /** Days of one EMS query: a month is read in ranges of this many days. */
  query_days: number;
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

export type EmsPoStatus = 'WAITING_PO' | 'ORDERED' | 'PARTLY_RECEIVED' | 'RECEIVED' | 'PO_CANCEL' | 'REJECTED';
export type EmsPoLabel = 'CANCELLED_BUT_RECEIVED' | 'LATE' | 'ISSUED';
/** Fields an Admin may correct (procurement-api ems_po_read.CORRECTABLE). */
export const CORRECTABLE_FIELDS = ['budget_dept', 'budget_dept_code', 'em_no', 'requestor_name', 'requestor_dept'] as const;
export type CorrectableField = (typeof CORRECTABLE_FIELDS)[number];

/** One WO line as stored from EMS, the Admin's corrections applied. */
export interface EmsPoLine {
  wo_no: string;
  is_emergency: boolean;
  block_month: string;
  prv_no: string;
  po_request_no: string;
  po_no: string;
  item: string;
  item_desc: string;
  request_qty: number;
  po_qty: number;
  receiving_qty: number;
  issue_qty: number | null;
  po_cancel: boolean;
  prv_status: string;
  request_date: string;
  po_date: string;
  receiving_date: string;
  delivery_confirm_date: string;
  vendor_name: string;
  budget_dept: string;
  budget_dept_code: string;
  em_no: string;
  requestor_name: string;
  requestor_dept: string;
  status: EmsPoStatus;
  is_open: boolean;
  labels: EmsPoLabel[];
  unit_price: number | null;
  /** ISSUE: the price of the PO's issues; PO: the PO's current price (provisional). */
  price_source: string;
  price_provisional: boolean;
  ignored: boolean;
  ignore_note: string;
  ignored_by: string;
  corrected: CorrectableField[];
  /** Corrected fields EMS changed since the correction. */
  ems_changed: CorrectableField[];
  ems_values: Record<CorrectableField, string>;
  synced_at: string;
}

/** At most this many requisitions per progress call (procurement-api ems_po_progress.MAX_REQUISITIONS). */
export const MAX_PROGRESS_IDS = 500;

/** The PO line of a requisition, for whoever may read the requisition. */
export interface RequisitionPo {
  requisition_id: string;
  /** Linked by emsWoNo, else emsPrvNo; null when not linked. */
  line: EmsPoLine | null;
  /** The line's received quantity that falls to this requisition (first used, first served). */
  allocated_qty: number | null;
  /** Requisitions sharing the line, this one included. */
  shared_with: number;
  /** Unlinked purchases: lines of the item requested since, linked to no requisition. */
  suggestions: EmsPoLine[];
}

export interface EmsPoLineQuery {
  open_only?: boolean;
  emergency?: boolean;
  status?: string;
  month?: string;
  q?: string;
  ignored?: boolean;
  limit?: number;
  offset?: number;
}

export interface CorrectionRow {
  wo_no: string;
  field: CorrectableField;
  value: string;
}

const query = (params: EmsPoLineQuery) =>
  new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString();

/** schedule: what a scheduled run reads; backfill: blocks not loaded yet, newest first; months: the given blocks. */
export type EmsSyncTrigger = 'schedule' | 'backfill' | 'months';

export const emsPoApi = {
  overview: (token: string) => request<EmsSyncOverview>('/api/v1/ems-po/sync', { token }),
  saveSettings: (token: string, version: number | null, settings: EmsSyncSettings) =>
    request<EmsSyncConfig>('/api/v1/ems-po/sync/settings', { method: 'PUT', token, body: { version, settings } }),
  start: (token: string, trigger: EmsSyncTrigger, blocks: { source: EmsSource; month: string }[] = []) =>
    request<EmsSyncStatus>('/api/v1/ems-po/sync/start', { method: 'POST', token, body: { trigger, blocks } }),
  stop: (token: string) => request<EmsSyncStatus>('/api/v1/ems-po/sync/stop', { method: 'POST', token }),
  lines: (token: string, params: EmsPoLineQuery) =>
    request<{ total: number; lines: EmsPoLine[] }>(`/api/v1/ems-po/lines?${query(params)}`, { token }),
  /** An empty value gives the EMS value back. */
  correct: (token: string, woNo: string, values: Partial<Record<CorrectableField, string>>) =>
    request<EmsPoLine>(`/api/v1/ems-po/lines/${encodeURIComponent(woNo)}/corrections`, { method: 'PUT', token, body: { values } }),
  /** All rows or none: CORRECTIONS_INVALID lists the bad rows in `errors`. */
  importCorrections: (token: string, corrections: CorrectionRow[]) =>
    request<{ set: number; cleared: number; unchanged: number }>('/api/v1/ems-po/corrections/import', { method: 'POST', token, body: { corrections } }),
  /** Requisitions the user may not read, or unknown, are left out. */
  progress: (token: string, requisitionIds: string[]) =>
    request<{ items: RequisitionPo[] }>('/api/v1/ems-po/progress', { method: 'POST', token, body: { requisition_ids: requisitionIds } }),
  ignore: (token: string, woNo: string, ignored: boolean, note = '') =>
    request<EmsPoLine>(`/api/v1/ems-po/lines/${encodeURIComponent(woNo)}/ignore`, { method: 'PUT', token, body: { ignored, note } }),
};
