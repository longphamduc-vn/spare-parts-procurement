import { EmsPoProgress, parseEmsPoRequest } from '../utils/progress';

/**
 * EMS base path. In dev Vite proxies /ems to the EMS simulator; in Docker nginx does.
 * Override with VITE_EMS_SIM_URL (same variable the ops-portal uses).
 */
const EMS_BASE = import.meta.env.VITE_EMS_SIM_URL || '/ems';

const PO_REQUEST_PATH = '/ems/spare_parts/po_request/retrieve.do';

// EMS session parameters; the simulator's fixtures use this demo user and organization.
const SESSION = { _ems_userId: '600001', _ems_organizationId: '20001', _ems_language: 'EN' };

/** Read EMS PO request progress for one item (and PRV number when known). */
export async function fetchPoProgress(
  itemCode: string,
  prvNo?: string,
  signal?: AbortSignal,
): Promise<EmsPoProgress | null> {
  const body = {
    params: SESSION,
    datasets: {
      ds_search: { cols: ['prvNo', 'organizationId'], rows: [[prvNo ?? '', SESSION._ems_organizationId]] },
      ds_param: { cols: ['item', 'prvNo'], rows: [[itemCode, prvNo ?? '']] },
    },
  };
  const res = await fetch(`${EMS_BASE}${PO_REQUEST_PATH}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new Error(`EMS responded ${res.status}`);
  const rows = parseEmsPoRequest(await res.json());
  return rows.find((r) => r.item === itemCode) ?? rows[0] ?? null;
}
