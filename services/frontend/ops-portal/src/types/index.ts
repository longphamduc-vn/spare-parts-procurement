export type RunStatus = 'pending' | 'running' | 'success' | 'failed' | 'cancelled' | 'waiting_approval';

export interface InputParamSchema {
  type: string;
  required?: boolean;
  default?: any;
  description?: string;
}

export interface WorkflowSummary {
  name: string;
  version: string;
  description?: string;
  trigger_type: string;
  inputs: Record<string, InputParamSchema>;
}

export interface WorkflowDetail extends WorkflowSummary {
  trigger: Record<string, any>;
  env: Record<string, string>;
  steps_count: number;
  publish_dataset?: string | null;
}

export interface RunRecord {
  run_id: string;
  workflow_name: string;
  status: RunStatus;
  inputs: Record<string, any>;
  outputs: Record<string, any>;
  error?: Record<string, any> | null;
  created_at: string;
  started_at?: string | null;
  completed_at?: string | null;
  /** How the run was started: api, cron, replay, approval... */
  trigger?: string;
  /** API key that started it (e.g. procurement-api). */
  consumer_id?: string;
  /** The user of the calling app (procurement-web): ssoId, "employee no + name". */
  actor_id?: string;
  actor_name?: string;
  /** What the user did (e.g. "Look up items in EMS") and on which screen. */
  action?: string;
  screen?: string;
}

export interface RunListResponse {
  items: RunRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface StepRunRecord {
  step_id: string;
  status: 'pending' | 'running' | 'success' | 'failed' | 'skipped' | 'cancelled' | 'waiting_approval';
  attempt: number;
  latency_ms: number;
  outputs?: any;
  started_at?: string | null;
  completed_at?: string | null;
  error?: Record<string, any> | null;
  /** Live progress of a long step (foreach). */
  progress?: StepProgress | null;
}

export interface StepProgress {
  done: number;
  total: number;
  failed: number;
}

export interface DatabaseTableMeta {
  db: 'opsflow' | 'ems_sim';
  table: string;
  description: string;
  row_count: number;
  columns: string[];
}

export interface DatabaseQueryResult {
  db: string;
  table: string;
  columns: string[];
  rows: Record<string, any>[];
  total: number;
  limit: number;
  offset: number;
}

export interface WireTelemetryItem {
  id: string;
  step_id: string;
  connector: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  request_body: string;
  response_status: number;
  response_body: string;
  latency_ms: number;
  error_highlight?: string;
}

