import { request } from './procurementApi';
import type {
  ConnectorHealth,
  DatabaseRows,
  DatabaseTable,
  DecisionResult,
  JsonObject,
  OpsDatabase,
  OpsHealth,
  ReloadResult,
  RunChange,
  StartedRun,
  RunApprovals,
  RunListResponse,
  RunLogs,
  RunRecord,
  StepRunRecord,
  WorkflowSummary,
} from '../types/ops';

/**
 * Operations area (super admins): procurement-api's /api/v1/ops/*, which calls ops-workflow with a
 * key kept on the server. The browser never talks to ops-workflow and holds no API key.
 */
const BASE = '/api/v1/ops';

export interface RunQuery {
  status?: string;
  workflow_name?: string;
  limit?: number;
  offset?: number;
}

export interface TableQuery {
  db: OpsDatabase;
  table: string;
  limit?: number;
  offset?: number;
  search?: string;
  order_by?: string;
  order_dir?: 'asc' | 'desc';
}

function queryOf(q: RunQuery | TableQuery): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(q) as [string, string | number | undefined][]) {
    if (v !== undefined && v !== '') params.set(k, String(v));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

const run = (runId: string) => `${BASE}/runs/${encodeURIComponent(runId)}`;

export const opsApi = {
  health: (token: string) => request<OpsHealth>(`${BASE}/health`, { token }),
  workflows: (token: string) => request<WorkflowSummary[]>(`${BASE}/workflows`, { token }),
  runs: (token: string, q: RunQuery = {}) => request<RunListResponse>(`${BASE}/runs${queryOf(q)}`, { token }),
  run: (token: string, runId: string) => request<RunRecord>(run(runId), { token }),
  steps: (token: string, runId: string) => request<StepRunRecord[]>(`${run(runId)}/steps`, { token }),
  logs: (token: string, runId: string) => request<RunLogs>(`${run(runId)}/logs`, { token }),
  approvals: (token: string, runId: string) => request<RunApprovals>(`${run(runId)}/approvals`, { token }),

  // Actions (ops.run)
  reload: (token: string) => request<ReloadResult>(`${BASE}/workflows/reload`, { method: 'POST', token }),
  start: (token: string, workflow: string, inputs: JsonObject, idempotencyKey: string) =>
    request<StartedRun>(`${BASE}/workflows/${encodeURIComponent(workflow)}/runs`, {
      method: 'POST', token, body: { inputs, idempotency_key: idempotencyKey },
    }),
  replay: (token: string, runId: string, newRun: boolean) =>
    request<StartedRun>(`${run(runId)}/replay`, { method: 'POST', token, body: { resume_from_failed: !newRun, new_run: newRun } }),
  cancel: (token: string, runId: string) => request<RunChange>(`${run(runId)}/cancel`, { method: 'POST', token }),
  decide: (token: string, runId: string, stepId: string, decision: 'approve' | 'reject', comment: string) =>
    request<DecisionResult>(`${run(runId)}/approvals/${encodeURIComponent(stepId)}`, {
      method: 'POST', token, body: { decision, comment },
    }),
  deleteLogs: (token: string, runId: string) => request<RunChange>(`${run(runId)}/logs`, { method: 'DELETE', token }),
  deleteRun: (token: string, runId: string) => request<RunChange>(run(runId), { method: 'DELETE', token }),
  deleteAll: (token: string) => request<RunChange>(`${BASE}/runs`, { method: 'DELETE', token }),

  // Connectors (ops.read, checked by procurement-api) and database view (ops.database)
  connectors: (token: string) => request<ConnectorHealth[]>(`${BASE}/connectors/health`, { token }),
  databaseTables: (token: string) => request<DatabaseTable[]>(`${BASE}/database/tables`, { token }),
  databaseRows: (token: string, q: TableQuery) => request<DatabaseRows>(`${BASE}/database/query${queryOf(q)}`, { token }),
};
