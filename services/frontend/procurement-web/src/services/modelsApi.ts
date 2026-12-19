/** Production models on procurement-api (/api/v1/master/production-models, design v7). */
import { request } from './procurementApi';

export interface ApiProductionModel {
  line_id: string;
  process_code: string;
  model_code: string;
  /** Has a production plan. */
  is_planned: boolean;
  updated_by: string;
  updated_at: string;
}

export interface ApiProductionModelIn {
  line_id: string;
  process_code: string;
  model_code: string;
  is_planned: boolean;
}

/** One problem of a refused batch (422 MODELS_INVALID); `key` is `line|process|model`. */
export interface ApiModelError {
  key: string;
  field: string;
  code: string;
  message: string;
}

export const modelKey = (line: string, process: string, model: string) => `${line}|${process}|${model}`;

export const modelsApi = {
  list: (token: string) => request<{ items: ApiProductionModel[] }>('/api/v1/master/production-models', { token }),
  /** Rows to add or change and keys to delete, all or nothing. */
  save: (token: string, upserts: ApiProductionModelIn[], deletes: string[]) =>
    request<void>('/api/v1/master/production-models/bulk', { method: 'POST', token, body: { upserts, deletes } }),
};
