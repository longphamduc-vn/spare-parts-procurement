/**
 * Operations area (super admins): ops-workflow's runs and workflows, as procurement-api's
 * /api/v1/ops/* returns them. Same field names as ops-workflow, so the old ops-portal's parts port as they are.
 */

/** Any JSON: workflow inputs, outputs and errors are defined by each workflow. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export interface OpsHealth {
  /** `ok`, or `unreachable` when the engine did not answer. */
  status: string;
  detail: string;
}

export interface InputParamSchema {
  type: string;
  required?: boolean;
  default?: JsonValue;
  description?: string | null;
}

export interface WorkflowSummary {
  name: string;
  version: string;
  description?: string | null;
  trigger_type: string;
  inputs: Record<string, InputParamSchema>;
}

export interface RunRecord {
  run_id: string;
  workflow_name: string;
  /** pending, running, waiting_approval, success, failed, cancelled (utils/runStatus.ts). */
  status: string;
  inputs: JsonObject;
  outputs: JsonObject;
  error?: JsonObject | null;
  created_at: string;
  started_at?: string | null;
  completed_at?: string | null;
  /** How the run was started: api, cron, replay, approval... */
  trigger?: string;
  /** Key that started it (e.g. procurement-api). */
  consumer_id?: string;
  /** The user of the calling app: ssoId, "employee no + name". */
  actor_id?: string;
  actor_name?: string;
  /** What the user did and on which screen. */
  action?: string;
  screen?: string;
}

export interface RunListResponse {
  items: RunRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface StepProgress {
  done: number;
  total: number;
  failed: number;
}

export interface StepRunRecord {
  step_id: string;
  /** A run status, or `skipped`. */
  status: string;
  attempt: number;
  latency_ms: number;
  outputs?: JsonValue;
  started_at?: string | null;
  completed_at?: string | null;
  error?: JsonObject | null;
  /** Live progress of a long step (foreach). */
  progress?: StepProgress | null;
}

export interface RunLogs {
  run_id: string;
  text: string;
}

export interface PendingApproval {
  step_id: string;
  waiting_since: string | null;
  assignees: string[];
  message?: string | null;
  timeout_sec?: number | null;
  on_timeout?: string | null;
}

export interface ApprovalDecision {
  decision: string;
  by: string;
  comment: string;
  decided_at: string;
}

export interface RunApprovals {
  run_id: string;
  status: string;
  pending: PendingApproval[];
  decisions: Record<string, ApprovalDecision>;
}

export interface StartedRun {
  run_id: string;
  workflow_name: string;
  status: string;
  created_at: string;
}

/** What ops-workflow did on cancel / delete. */
export interface RunChange {
  run_id: string;
  status: string;
  message: string;
  deleted_count?: number | null;
  deleted_logs_count?: number | null;
}

export interface DecisionResult {
  run_id: string;
  step_id: string;
  decision: string;
  /** The logged-in user who decided. */
  decided_by: string;
  status: string;
}

export interface ReloadResult {
  status: string;
  message: string;
  count: number;
  workflows: JsonValue[];
  errors: JsonValue[];
}

/** Can procurement-api reach a system it depends on (checked by the server). */
export interface ConnectorHealth {
  /** Logical name: ops-workflow, ems, sso, edms. */
  name: string;
  simulated: boolean;
  status: 'online' | 'error' | 'offline';
  latency_ms?: number | null;
  http_status?: number | null;
  detail?: string;
}

export type OpsDatabase = 'opsflow' | 'ems_sim';

export interface DatabaseTable {
  db: OpsDatabase;
  table: string;
  description: string;
  row_count: number;
  columns: string[];
}

export interface DatabaseRows {
  db: string;
  table: string;
  columns: string[];
  rows: Record<string, JsonValue>[];
  total: number;
  limit: number;
  offset: number;
}
