import type { EmsPoLine } from '../services/emsPoApi';

/** The correctable fields of `poLine`, as EMS gave them. */
export const PO_LINE_EMS = {
  budget_dept: 'Team A', budget_dept_code: 'TA', em_no: 'EM-1', requestor_name: 'Requestor 1', requestor_dept: 'Dept 1',
};

/** A stored EMS PO line for tests (values invented), partly received. */
export const poLine = (over: Partial<EmsPoLine> = {}): EmsPoLine => ({
  wo_no: 'WO-0001', is_emergency: false, block_month: '2026-01', prv_no: 'PRV-1', po_request_no: 'PR-1', po_no: 'PO-1',
  item: 'Q0000001', item_desc: 'Bearing', request_qty: 4, po_qty: 4, receiving_qty: 1, issue_qty: null, po_cancel: false,
  prv_status: 'APPROVED', request_date: '2026-01-05', po_date: '2026-01-08', receiving_date: '', delivery_confirm_date: '2026-02-01',
  vendor_name: 'Vendor 1', ...PO_LINE_EMS, status: 'PARTLY_RECEIVED', is_open: true, labels: [], unit_price: 12.5, price_source: 'PO',
  price_provisional: true, ignored: false, ignore_note: '', ignored_by: '', corrected: [], ems_changed: [], ems_values: PO_LINE_EMS,
  synced_at: '2026-12-15T01:00:00Z', ...over,
});
