import { request } from './procurementApi';
import type {
  OpsHealth,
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

function queryOf(q: RunQuery): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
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
};
