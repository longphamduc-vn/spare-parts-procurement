/**
 * Item catalogue on procurement-api (Item, Item Desc, Catalog Group, Maker, Model).
 * Searching reads the catalogue only; a lookup fetches the Q-codes it lacks from EMS once.
 * Admins crawl the EMS catalogue by hand: load the category list, then crawl chosen, stale or all
 * categories, with settings they can change.
 */
import { request } from './procurementApi';
import type { ItemBuyer } from '../utils/sourcing';

export interface DrawingImage {
  /** Absent on older APIs (before uploads). */
  id?: number;
  drawing_no: string;
  sha256: string;
  width: number;
  height: number;
  bytes: number;
  /** API paths (prefix with apiUrl). */
  url: string;
  thumb_url: string;
  /** "fdm" (scraped from FDM) or "upload" (a user's picture). */
  source?: 'fdm' | 'upload';
  /** Hidden by an admin / LEC: listed so that it can be shown again, never displayed. */
  hidden?: boolean;
  uploaded_by?: string;
  created_at?: string;
}

/** A picture file to add to a Q-code's drawings. */
export interface DrawingUpload {
  fileName: string;
  contentType: string;
  /** The file, base64 without the data: prefix. */
  dataBase64: string;
}

export interface QcodeDrawings {
  qcode: string;
  images: DrawingImage[];
}

export type BlockReason = 'STOP_PO' | 'NO_PRICE' | 'DISUSE';

export interface ItemStatus {
  item: string;
  stop_po: boolean;
  disuse: boolean;
  aging: boolean;
  unit_price_status_code: string;
  unit_price_flag: string;
  transfer: boolean;
  transfer_qty: number;
  wait_repair: boolean;
  wait_repair_qty: number;
  po_opt_target: boolean;
  item_status_code: string;
  checked_at: string | null;
  ref_price: number | null;
  onhand_qty: number | null;
  allocated_qty: number | null;
  available_qty: number | null;
  uom: string;
  fdm_url: string;
  hold_reason: string;
  stop_po_detail?: boolean;
  stop_po_reason: string;
  price_reg_status: string;
  unit_price_po: number | null;
  alternate_item: string;
  min_order_qty: number | null;
  buy_item_type: string;
  vendor_name: string;
  request_qty: number | null;
  po_standby_qty: number | null;
  po_remained_qty: number | null;
  detail_checked_at: string | null;
  status_changed_at: string | null;
  last_error: string;
  red_flag: boolean;
  ref_price_repair: number | null;
  ref_price_reuse: number | null;
  stock_transfer_qty: number | null;
  stock_repair_request_qty: number | null;
  stock_wait_repair_qty: number | null;
  stock_checked_at: string | null;
  quality_mgt_target: boolean;
  stop_po_desc: string;
  stop_po_requestor: string;
  stop_po_implemented_at: string;
  unit_price_po_exact: number | null;
  price_by_site: Record<string, number>;
  /** The user's own EMS site among price_by_site (from procurement-api's endpoint map). */
  own_site?: string;
  lowest_unit_price: number | null;
  lowest_unit_price_org: string;
  unit_price_gap_pct: number | null;
  price_checked_at: string | null;
  lead_time_days: number | null;
  target_checked_at: string | null;
  can_purchase: boolean;
  /** Last error of each refresh step ("stock" | "interlock" | "price" | "target" | "detail"); absent on older APIs. */
  step_errors?: Record<string, string>;
  block_reasons: BlockReason[];
  team_stock?: TeamStockEntry[];
}

export interface TeamStockEntry {
  department_code: string;
  department_name: string;
  onhand_qty: number;
  issuing_qty: number;
  note: string;
  updated_at: string | null;
}

export interface CatalogItem {
  item: string;
  item_desc: string;
  catalog_group: string;
  category_code: string;
  maker: string;
  model: string;
  inventory_item_id: string;
  updated_at: string;
  status?: ItemStatus | null;
}

export interface ItemLookupResult {
  items: CatalogItem[];
  not_found: string[];
  /** Codes fetched from EMS by this lookup (new in the catalogue). */
  fetched: string[];
}

export interface ItemCheckResult {
  items: CatalogItem[];
  not_found: string[];
}

export interface StockSearchParams {
  category_code?: string;
  category_desc?: string;
  model?: string;
  /** Several maker models: EMS is asked once per model, duplicates merged. */
  models?: string[];
  stock_only?: boolean;
}

export interface StockSearchResult {
  items: CatalogItem[];
  total: number;
  models_without_results?: string[];
}

export interface ItemStatusRefreshJob {
  job_id: string;
  running: boolean;
  total: number;
  done: number;
  failed: number;
  skipped: number;
  not_found: string[];
  started_at: string | null;
  finished_at: string | null;
  last_error: string;
  /** Current step: stock | interlock | price | target | detail | '' (finished or older API). */
  phase?: string;
}

export interface ItemStatusHistoryRow {
  id: number;
  item: string;
  field: string;
  old_value: string;
  new_value: string;
  changed_at: string;
  previous_checked_at: string | null;
  source: 'daily' | 'manual' | 'first' | string;
}

export interface DailyRefreshStatus {
  enabled: boolean;
  daily_at: string;
  timezone: string;
  running: boolean;
  last_run_at: string | null;
  last_total: number;
  last_done: number;
  last_failed: number;
  last_skipped: number;
  last_error: string;
}

export interface ItemCategory {
  code: string;
  description: string;
  item_count: number | null;
  last_synced_at: string | null;
  last_error: string;
  maybe_truncated: boolean;
}

export type CrawlMode = 'selected' | 'stale' | 'all';

/** How the crawl runs (Settings > Items > Crawl settings). */
export interface CrawlSettings {
  interval_seconds: number;
  /** Rows EMS returns at most per category; 0 = no known limit. */
  row_cap: number;
  stale_hours: number;
  max_consecutive_errors: number;
  /** Categories the stale / all crawls skip. */
  excluded: string[];
}

export interface CrawlConfig {
  settings: CrawlSettings;
  defaults: CrawlSettings;
  /** null: never saved. */
  version: number | null;
  updated_at: string | null;
  updated_by: string;
}

export interface ItemSyncStatus {
  running: boolean;
  phase: 'idle' | 'categories' | 'items' | string;
  categories_total: number;
  categories_done: number;
  categories_failed: number;
  current_category: string;
  items_upserted: number;
  started_at: string | null;
  finished_at: string | null;
  last_error: string;
}

export const MAX_LOOKUP = 200;
export const MAX_STATUS_REFRESH = 50;

/** Q-codes in pasted text: split on spaces, commas, semicolons and new lines; upper-cased, unique. */
export function parseCodes(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((c) => c.trim().toUpperCase()).filter(Boolean))];
}

export const itemsApi = {
  search: (
    token: string,
    q: { q?: string; catalogGroup?: string; categoryCode?: string; maker?: string; limit?: number; offset?: number },
  ) => {
    const params = new URLSearchParams();
    if (q.q) params.set('q', q.q);
    if (q.catalogGroup) params.set('catalog_group', q.catalogGroup);
    if (q.categoryCode) params.set('category_code', q.categoryCode);
    if (q.maker) params.set('maker', q.maker);
    params.set('limit', String(q.limit ?? 100));
    params.set('offset', String(q.offset ?? 0));
    return request<{ items: CatalogItem[]; total: number }>(`/api/v1/items?${params}`, { token });
  },
  lookup: (token: string, codes: string[]) =>
    request<ItemLookupResult>('/api/v1/items/lookup', { method: 'POST', token, body: { codes } }),
  check: (token: string, codes: string[]) =>
    request<ItemCheckResult>('/api/v1/items/check', { method: 'POST', token, body: { codes } }),
  /** Search EMS stock status by catalog category and/or maker part model. */
  stockSearch: (token: string, params: StockSearchParams) =>
    request<StockSearchResult>('/api/v1/items/stock-search', { method: 'POST', token, body: params }),
  /** Purchaser assignment from EMS (item-popup), at most 50 codes per call. */
  buyers: (token: string, codes: string[]) =>
    request<ItemBuyer[]>('/api/v1/items/buyers', { method: 'POST', token, body: { codes } }),
  startStatusRefresh: (token: string, codes: string[]) =>
    request<ItemStatusRefreshJob>('/api/v1/items/status/refresh', {
      method: 'POST',
      token,
      body: { codes },
    }),
  statusRefresh: (token: string, jobId: string) =>
    request<ItemStatusRefreshJob>(`/api/v1/items/status/refresh/${encodeURIComponent(jobId)}`, { token }),
  /** Drawing images of a Q-code from FDM (read from FDM the first time, then kept by procurement-api). */
  drawings: (token: string, code: string) =>
    request<QcodeDrawings>(`/api/v1/items/${encodeURIComponent(code)}/drawings`, { token }),
  uploadDrawing: (token: string, code: string, file: DrawingUpload) =>
    request<DrawingImage>(`/api/v1/items/${encodeURIComponent(code)}/drawings`, {
      method: 'POST',
      token,
      body: { file_name: file.fileName, content_type: file.contentType, data_base64: file.dataBase64 },
    }),
  removeDrawing: (token: string, code: string, id: number) =>
    request<void>(`/api/v1/items/${encodeURIComponent(code)}/drawings/${id}`, { method: 'DELETE', token }),
  setDrawingHidden: (token: string, code: string, id: number, hidden: boolean) =>
    request<DrawingImage>(`/api/v1/items/${encodeURIComponent(code)}/drawings/${id}/hidden`, {
      method: 'PUT',
      token,
      body: { hidden },
    }),
  reorderDrawings: (token: string, code: string, imageIds: number[]) =>
    request<QcodeDrawings>(`/api/v1/items/${encodeURIComponent(code)}/drawings/order`, {
      method: 'PUT',
      token,
      body: { image_ids: imageIds },
    }),
  /** Thumbnail paths of the codes whose drawings are already kept (FDM is not asked). */
  drawingThumbs: (token: string, codes: string[]) =>
    request<{ thumbs: Record<string, string> }>('/api/v1/drawings/thumbs', { method: 'POST', token, body: { codes } }),
  getItemStatus: (token: string, code: string) =>
    request<{ item: string; status: ItemStatus | null }>(`/api/v1/items/${encodeURIComponent(code)}/status`, { token }),
  refreshDetail: (token: string, code: string, force = false) =>
    request<{ item: string; status: ItemStatus | null }>(`/api/v1/items/${encodeURIComponent(code)}/detail`, {
      method: 'POST',
      token,
      body: { force },
    }),
  getItemHistory: (token: string, code: string, limit = 50, offset = 0) =>
    request<{ items: ItemStatusHistoryRow[]; total: number }>(
      `/api/v1/items/${encodeURIComponent(code)}/status/history?limit=${limit}&offset=${offset}`,
      { token },
    ),
  listStatusChanges: (token: string, q: { since?: string; field?: string; limit?: number; offset?: number } = {}) => {
    const params = new URLSearchParams();
    if (q.since) params.set('since', q.since);
    if (q.field) params.set('field', q.field);
    params.set('limit', String(q.limit ?? 100));
    params.set('offset', String(q.offset ?? 0));
    return request<{ items: ItemStatusHistoryRow[]; total: number }>(`/api/v1/items/status/changes?${params}`, { token });
  },
  watch: (token: string, codes: string[], source = 'requisition') =>
    request<{ codes: string[] }>('/api/v1/items/watch', { method: 'POST', token, body: { codes, source } }),
  unwatch: (token: string, codes: string[]) =>
    request<{ codes: string[] }>('/api/v1/items/watch', { method: 'DELETE', token, body: { codes } }),
  dailyStatus: (token: string) => request<DailyRefreshStatus>('/api/v1/items/status/daily', { token }),
  listCategories: (token: string) =>
    request<{ categories: ItemCategory[] }>('/api/v1/items/categories', { token }),
  /** Step 1 of the crawl: the category list from EMS (crawls no item). */
  refreshCategories: (token: string) =>
    request<{ categories: ItemCategory[] }>('/api/v1/items/categories/refresh', { method: 'POST', token }),
  /** Step 2: crawl the chosen categories, the stale ones or all of them. */
  startSync: (token: string, mode: CrawlMode, categoryCodes: string[] = []) =>
    request<ItemSyncStatus>('/api/v1/items/sync', {
      method: 'POST',
      token,
      body: { mode, category_codes: categoryCodes },
    }),
  crawlSettings: (token: string) => request<CrawlConfig>('/api/v1/items/crawl-settings', { token }),
  saveCrawlSettings: (token: string, version: number | null, settings: CrawlSettings) =>
    request<CrawlConfig>('/api/v1/items/crawl-settings', { method: 'PUT', token, body: { version, settings } }),
  syncStatus: (token: string) => request<ItemSyncStatus>('/api/v1/items/sync', { token }),
  stopSync: (token: string) =>
    request<ItemSyncStatus>('/api/v1/items/sync/stop', { method: 'POST', token }),
};
