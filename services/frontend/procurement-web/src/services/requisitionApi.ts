/**
 * Requisitions on procurement-api (/api/v1/requisitions): the web's RequisitionItem documents,
 * with reviewHistory filled by the API. A save names the `version` it read.
 */
import type { RequisitionItem, ReviewEvent } from '../types';
import { request } from './procurementApi';

export interface ApiRequisition {
  requisition: RequisitionItem;
  /** Name it when saving; another value is refused (REQUISITION_CHANGED). */
  version: number;
  updated_at: string;
  updated_by: string;
}

export interface ApiRequisitionList {
  items: ApiRequisition[];
  total: number;
}

export interface RequisitionFilter {
  status?: string[];
  team?: string;
  /** Employee number of the requestor. */
  requestor?: string;
  item_code?: string;
  batch_id?: string;
  /** Lead of a part: the requisitions of the whole team. */
  wide?: boolean;
}

/** Largest page the API serves. */
export const PAGE_SIZE = 2000;

export function listQuery(filter: RequisitionFilter = {}, limit = PAGE_SIZE, offset = 0): string {
  const q = new URLSearchParams();
  for (const s of filter.status ?? []) q.append('status', s);
  for (const key of ['team', 'requestor', 'item_code', 'batch_id'] as const) {
    const value = filter[key];
    if (value) q.set(key, value);
  }
  if (filter.wide) q.set('wide', 'true');
  q.set('limit', String(limit));
  q.set('offset', String(offset));
  return q.toString();
}

export const requisitionApi = {
  list: (token: string, filter: RequisitionFilter = {}, offset = 0, signal?: AbortSignal) =>
    request<ApiRequisitionList>(`/api/v1/requisitions?${listQuery(filter, PAGE_SIZE, offset)}`, { token, signal }),
  get: (token: string, id: string, signal?: AbortSignal) =>
    request<ApiRequisition>(`/api/v1/requisitions/${encodeURIComponent(id)}`, { token, signal }),
  /** Register requisitions (all or none); their review history starts empty. */
  create: (token: string, requisitions: RequisitionItem[]) =>
    request<ApiRequisitionList>('/api/v1/requisitions', { method: 'POST', token, body: { requisitions } }),
  /** Save a requisition read at `version`, with the review steps added since. */
  save: (token: string, id: string, version: number, requisition: RequisitionItem, events: ReviewEvent[] = []) =>
    request<ApiRequisition>(`/api/v1/requisitions/${encodeURIComponent(id)}`, {
      method: 'PUT', token, body: { version, requisition, events },
    }),
};

/** Every requisition matching the filter, page by page. */
export async function listAllRequisitions(
  token: string, filter: RequisitionFilter = {}, signal?: AbortSignal,
): Promise<ApiRequisition[]> {
  const out: ApiRequisition[] = [];
  for (;;) {
    const page = await requisitionApi.list(token, filter, out.length, signal);
    out.push(...page.items);
    if (page.items.length === 0 || out.length >= page.total) return out;
  }
}
