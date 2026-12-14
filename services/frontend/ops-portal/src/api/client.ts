import {
  WorkflowSummary,
  RunListResponse,
  RunRecord,
  StepRunRecord,
  DatabaseTableMeta,
  DatabaseQueryResult,
} from '../types';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';
const API_KEY = import.meta.env.VITE_API_KEY || 'test_api_key';

const defaultHeaders = {
  'Content-Type': 'application/json',
  'X-API-Key': API_KEY,
};

/** Demo data is only served when explicitly enabled (VITE_ENABLE_MOCKS=true). */
export const MOCKS_ENABLED = import.meta.env.VITE_ENABLE_MOCKS === 'true';

export interface PendingApproval {
  step_id: string;
  waiting_since: string | null;
  assignees: string[];
  message?: string | null;
  timeout_sec?: number | null;
  on_timeout?: string | null;
}

export interface RunApprovals {
  run_id: string;
  status: string;
  pending: PendingApproval[];
  decisions: Record<string, { decision: string; by: string; comment: string; decided_at: string }>;
}

async function problemMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    return body.detail || body.title || res.statusText;
  } catch {
    return res.statusText || `HTTP ${res.status}`;
  }
}

// Mock data fallbacks for seamless standalone development & preview
const MOCK_WORKFLOWS: WorkflowSummary[] = [
  {
    name: 'equipment-status-lookup',
    version: '1.0',
    description: 'Look up equipment WIP entity status, work order master details, and maintenance history from Nexacro EMS',
    trigger_type: 'cron',
    inputs: {
      wip_entity_id: { type: 'string', required: true, default: '337389615', description: 'Target WIP Entity ID or Equipment Work Order ID' },
      organization_id: { type: 'string', required: true, default: '20001', description: 'Target EMS Organization Unit ID' },
      alert_channel: { type: 'string', required: false, default: '#ops-alerts', description: 'Destination notification channel' },
    },
  },
  {
    name: 'spare-parts-inventory-audit',
    version: '1.0',
    description: 'Audit warehouse spare parts inventory against minimum safety stock thresholds in EMS database',
    trigger_type: 'manual',
    inputs: {
      warehouse_id: { type: 'string', required: true, default: 'WH-MAIN-01', description: 'Target Warehouse Code' },
      category: { type: 'string', required: false, default: 'PNEUMATICS', description: 'Spare part category' },
    },
  },
  {
    name: 'spare-parts-replenishment-check',
    version: '1.0',
    description: 'Checks the EMS session, reads stock status, target stock, PO interlocks and item detail, and decides per Q-code: OK, BUY, RFQ, TRANSFER, REPAIR or BLOCKED',
    trigger_type: 'manual',
    inputs: {
      item_codes: { type: 'list', required: false, default: ['QCAB07457', 'QDAB76216'], description: 'Q-codes to check' },
      organization_id: { type: 'string', required: false, default: '20001', description: 'EMS organization of the logged-in session' },
    },
  },
  {
    name: 'purchase-order-tracking',
    version: '1.0',
    description: 'Track PO statuses across 4 channels (Stock Transfer, Internal PO, Standard PO, Urgent PO)',
    trigger_type: 'cron',
    inputs: {
      po_number: { type: 'string', required: true, default: 'PO-2026-11002' },
    },
  },
  {
    name: 'spare-parts-inventory-sync',
    version: '1.0',
    description: 'Periodic ETL synchronization of EMS spare parts stock into normalized SQLite read-models',
    trigger_type: 'cron',
    inputs: {},
  },
  {
    name: 'target-stock-optimization',
    version: '1.1',
    description: 'Nightly batch re-calculation of dynamic target buffer stock levels across all manufacturing lines',
    trigger_type: 'cron',
    inputs: {},
  },
];

const MOCK_RUNS: RunRecord[] = [
  {
    run_id: 'run_01H9A8Z12',
    workflow_name: 'equipment-status-lookup',
    status: 'failed',
    inputs: { wip_entity_id: '337389615', organization_id: '20001', alert_channel: '#ops-alerts' },
    outputs: {},
    error: {
      kind: 'connector',
      step_id: 'get_wip_entity',
      message: "NexacroApiError: SESSION_EXPIRED (-1) - Please re-login with valid credentials",
    },
    created_at: new Date(Date.now() - 90000).toISOString(),
    started_at: new Date(Date.now() - 89000).toISOString(),
    completed_at: new Date(Date.now() - 85000).toISOString(),
  },
  {
    run_id: 'run_01H9A7X99',
    workflow_name: 'spare-parts-inventory-audit',
    status: 'success',
    inputs: { warehouse_id: 'WH-MAIN-01', category: 'PNEUMATICS' },
    outputs: { audited_items_count: 142, low_stock_alerts: 3 },
    created_at: new Date(Date.now() - 15 * 60000).toISOString(),
    started_at: new Date(Date.now() - 15 * 60000 + 500).toISOString(),
    completed_at: new Date(Date.now() - 15 * 60000 + 3920).toISOString(),
  },
  {
    run_id: 'run_01H9A6W55',
    workflow_name: 'spare-parts-replenishment-check',
    status: 'waiting_approval',
    inputs: { item_codes: ['QCAB07457', 'QDAB76216'], organization_id: '20001' },
    outputs: { items_checked: 2, attention: 1 },
    created_at: new Date(Date.now() - 32 * 60000).toISOString(),
    started_at: new Date(Date.now() - 32 * 60000 + 800).toISOString(),
  },
  {
    run_id: 'run_01H9A5M10',
    workflow_name: 'purchase-order-tracking',
    status: 'success',
    inputs: { po_number: 'PO-2026-11002' },
    outputs: { tracking_status: 'IN_TRANSIT', eta: '2026-11-15' },
    created_at: new Date(Date.now() - 50 * 60000).toISOString(),
    started_at: new Date(Date.now() - 50 * 60000 + 200).toISOString(),
    completed_at: new Date(Date.now() - 50 * 60000 + 1090).toISOString(),
  },
];

/**
 * GET a JSON answer, or null when the engine cannot be reached or answers an error. The failure is
 * logged here; screens show the engine as unreachable (health check) and fall back to empty data.
 */
async function getJson<T>(url: string, init: RequestInit = { headers: defaultHeaders }): Promise<T | null> {
  try {
    const res = await fetch(url, init);
    if (res.ok) return (await res.json()) as T;
    console.warn(`GET ${url} answered HTTP ${res.status}`);
  } catch (err) {
    console.warn(`GET ${url} failed:`, err);
  }
  return null;
}

export const opsClient = {
  async getHealth(): Promise<{ status: string }> {
    const health = await getJson<{ status: string }>('/health', {});
    if (health) return health;
    return { status: MOCKS_ENABLED ? 'ok' : 'unreachable' };
  },

  async listWorkflows(): Promise<WorkflowSummary[]> {
    const data = await getJson<WorkflowSummary[]>(`${API_BASE}/workflows`);
    if (data) return data;
    return MOCKS_ENABLED ? MOCK_WORKFLOWS : [];
  },

  async reloadWorkflows(): Promise<{ status: string; message: string; count: number; workflows: any[]; errors: any[] }> {
    try {
      const res = await fetch(`${API_BASE}/workflows/reload`, {
        method: 'POST',
        headers: defaultHeaders,
      });
      if (res.ok) return await res.json();
      return { status: 'error', message: `Server returned status ${res.status}`, count: 0, workflows: [], errors: [] };
    } catch (err: any) {
      return { status: 'error', message: err.message || 'Connection error', count: 0, workflows: [], errors: [] };
    }
  },

  async listRuns(params?: { status?: string; workflow_name?: string; limit?: number; offset?: number }): Promise<RunListResponse> {
    const url = new URL(`${window.location.origin}${API_BASE}/runs`);
    if (params?.status && params.status !== 'all') url.searchParams.set('status', params.status);
    if (params?.workflow_name) url.searchParams.set('workflow_name', params.workflow_name);
    if (params?.limit) url.searchParams.set('limit', String(params.limit));
    if (params?.offset) url.searchParams.set('offset', String(params.offset));
    const data = await getJson<RunListResponse>(url.toString());
    if (data) return data;

    if (!MOCKS_ENABLED) {
      return { items: [], total: 0, limit: params?.limit || 50, offset: params?.offset || 0 };
    }
    let filtered = [...MOCK_RUNS];
    if (params?.status && params.status !== 'all') {
      filtered = filtered.filter(r => r.status === params.status);
    }
    if (params?.workflow_name) {
      filtered = filtered.filter(r => r.workflow_name === params.workflow_name);
    }
    return {
      items: filtered,
      total: filtered.length,
      limit: params?.limit || 50,
      offset: params?.offset || 0,
    };
  },

  async getRun(runId: string): Promise<RunRecord | null> {
    const data = await getJson<RunRecord>(`${API_BASE}/runs/${runId}`);
    if (data) return data;
    return MOCKS_ENABLED ? MOCK_RUNS.find(r => r.run_id === runId) || null : null;
  },

  async getRunSteps(runId: string): Promise<StepRunRecord[]> {
    const data = await getJson<StepRunRecord[]>(`${API_BASE}/runs/${runId}/steps`);
    if (data) return data;

    // Mock steps only for the static prototype placeholder run_01H9A8Z12
    if (MOCKS_ENABLED && runId === 'run_01H9A8Z12') {
      return [
        {
          step_id: 'get_wip_entity',
          status: 'failed',
          attempt: 3,
          latency_ms: 1250,
          started_at: new Date(Date.now() - 89000).toISOString(),
          completed_at: new Date(Date.now() - 85000).toISOString(),
          error: {
            kind: 'connector',
            message: 'NexacroApiError: SESSION_EXPIRED (-1) on /woSearchNav/retrieveWipEntity.do',
          },
        },
        {
          step_id: 'transform_wip_data',
          status: 'skipped',
          attempt: 0,
          latency_ms: 0,
        },
        {
          step_id: 'query_master_details',
          status: 'skipped',
          attempt: 0,
          latency_ms: 0,
        },
        {
          step_id: 'notify_slack',
          status: 'skipped',
          attempt: 0,
          latency_ms: 0,
        },
      ];
    }

    return [];
  },

  async getRunLogs(runId: string): Promise<string> {
    try {
      const res = await fetch(`${API_BASE}/runs/${runId}/logs`, { headers: defaultHeaders });
      if (res.ok) {
        return await res.text();
      }
      if (res.status === 404) {
        // Log file does not exist or has been deleted
        return '';
      }
      const errBody = await res.text();
      return `[ERROR ${res.status}] Failed to fetch logs: ${errBody}`;
    } catch (err: any) {
      console.warn('Network error fetching run logs:', err);
      return '';
    }
  },

  async triggerRun(workflowName: string, inputs: Record<string, any>, idempotencyKey?: string): Promise<{ run_id: string; status: string }> {
    const res = await fetch(`${API_BASE}/workflows/${workflowName}/runs`, {
      method: 'POST',
      headers: {
        ...defaultHeaders,
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify({ inputs, idempotency_key: idempotencyKey }),
    });
    if (!res.ok) {
      throw new Error(`Failed to trigger workflow: ${await problemMessage(res)}`);
    }
    return await res.json();
  },

  async replayRun(runId: string, options: { resume_from_failed?: boolean; new_run?: boolean } = {}): Promise<{ run_id: string; status: string }> {
    const res = await fetch(`${API_BASE}/runs/${runId}/replay`, {
      method: 'POST',
      headers: defaultHeaders,
      body: JSON.stringify({
        resume_from_failed: options.resume_from_failed ?? true,
        new_run: options.new_run ?? false,
      }),
    });
    if (!res.ok) {
      throw new Error(`Failed to replay run: ${await problemMessage(res)}`);
    }
    return await res.json();
  },

  async cancelRun(runId: string): Promise<void> {
    const res = await fetch(`${API_BASE}/runs/${runId}/cancel`, {
      method: 'POST',
      headers: defaultHeaders,
    });
    if (!res.ok) {
      throw new Error(`Failed to cancel run: ${await problemMessage(res)}`);
    }
  },

  async getRunApprovals(runId: string): Promise<RunApprovals | null> {
    return getJson<RunApprovals>(`${API_BASE}/runs/${runId}/approvals`);
  },

  async decideApproval(
    runId: string,
    stepId: string,
    decision: 'approve' | 'reject',
    comment: string,
  ): Promise<void> {
    const res = await fetch(`${API_BASE}/runs/${runId}/approvals/${stepId}`, {
      method: 'POST',
      headers: defaultHeaders,
      body: JSON.stringify({ decision, comment }),
    });
    if (!res.ok) {
      throw new Error(await problemMessage(res));
    }
  },

  async deleteRunLogs(runId: string): Promise<boolean> {
    try {
      const res = await fetch(`${API_BASE}/runs/${runId}/logs`, {
        method: 'DELETE',
        headers: defaultHeaders,
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  async deleteRun(runId: string): Promise<boolean> {
    try {
      const res = await fetch(`${API_BASE}/runs/${runId}`, {
        method: 'DELETE',
        headers: defaultHeaders,
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  async deleteAllRuns(): Promise<{ success: boolean; deleted_count: number; message?: string }> {
    try {
      const res = await fetch(`${API_BASE}/runs`, {
        method: 'DELETE',
        headers: defaultHeaders,
      });
      if (res.ok) {
        const data = await res.json();
        return { success: true, deleted_count: data.deleted_count ?? 0, message: data.message };
      }
      return { success: false, deleted_count: 0, message: `Failed with status ${res.status}` };
    } catch (err: any) {
      return { success: false, deleted_count: 0, message: err.message || 'Connection error' };
    }
  },

  async listDatabaseTables(): Promise<DatabaseTableMeta[]> {
    const data = await getJson<DatabaseTableMeta[]>(`${API_BASE}/database/tables`);
    if (data) return data;
    return [];
  },

  async queryDatabaseTable(params: {
    db: string;
    table: string;
    limit?: number;
    offset?: number;
    search?: string;
    order_by?: string;
    order_dir?: string;
  }): Promise<DatabaseQueryResult | null> {
    const query = new URLSearchParams({
      db: params.db,
      table: params.table,
      limit: String(params.limit ?? 50),
      offset: String(params.offset ?? 0),
      order_dir: params.order_dir ?? 'desc',
    });
    if (params.search) query.append('search', params.search);
    if (params.order_by) query.append('order_by', params.order_by);
    return getJson<DatabaseQueryResult>(`${API_BASE}/database/query?${query.toString()}`);
  },
};

