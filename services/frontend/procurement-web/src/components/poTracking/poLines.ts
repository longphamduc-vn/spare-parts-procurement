import type { BadgeVariant } from '../common/Badge';
import type { CorrectableField, EmsPoLabel, EmsPoLineQuery, EmsPoStatus } from '../../services/emsPoApi';

/** open: still waiting; action: rejected PRVs nobody set aside; aside: the ones set aside; all. */
export type PoView = 'open' | 'action' | 'all' | 'aside';
export type PoSource = 'all' | 'po' | 'emergency';

export interface PoFilters {
  view: PoView;
  source: PoSource;
  /** YYYY-MM or empty. */
  month: string;
  q: string;
}

export const DEFAULT_FILTERS: PoFilters = { view: 'open', source: 'all', month: '', q: '' };
export const PAGE_SIZE = 100;

/** The server query of the filters (procurement-api GET /ems-po/lines). */
export function queryOf(f: PoFilters, offset: number): EmsPoLineQuery {
  const view: Record<PoView, EmsPoLineQuery> = {
    open: { open_only: true, ignored: false },
    action: { status: 'REJECTED', ignored: false },
    all: {},
    aside: { ignored: true },
  };
  return {
    ...view[f.view],
    emergency: f.source === 'all' ? undefined : f.source === 'emergency',
    month: /^\d{4}-\d{2}$/.test(f.month) ? f.month : undefined,
    q: f.q.trim() || undefined,
    limit: PAGE_SIZE,
    offset,
  };
}

/** Status colours of the app (frontend-ui.md): waiting amber, ordered cyan, received green, rejected rose. */
export const STATUS_VARIANT: Record<EmsPoStatus, BadgeVariant> = {
  WAITING_PO: 'warning',
  ORDERED: 'info',
  PARTLY_RECEIVED: 'blue',
  RECEIVED: 'success',
  PO_CANCEL: 'neutral',
  REJECTED: 'danger',
};

export const STATUS_LABEL: Record<EmsPoStatus, string> = {
  WAITING_PO: 'Waiting for PO',
  ORDERED: 'Ordered',
  PARTLY_RECEIVED: 'Partly received',
  RECEIVED: 'Received',
  PO_CANCEL: 'PO cancelled',
  REJECTED: 'Rejected',
};

export const LABEL_TEXT: Record<EmsPoLabel, string> = {
  CANCELLED_BUT_RECEIVED: 'Cancelled but received',
  LATE: 'Late',
  ISSUED: 'Issued',
};

/** "2026-01-05" from the stored date; "" stays "—". */
export const shownDate = (value: string) => value || '—';

export const formatQty = (n: number | null) => (n === null ? '—' : Number.isInteger(n) ? String(n) : n.toFixed(2));

export const FIELD_LABEL: Record<CorrectableField, string> = {
  budget_dept: 'Budget team',
  budget_dept_code: 'Budget team code',
  em_no: 'EM No',
  requestor_name: 'Requestor',
  requestor_dept: 'Requestor department',
};
