import { type NexacroItemInfo, effectiveStatus } from '../../../data/nexacroItems';
import type { RequisitionItem } from '../../../types/requisition';
import type { ReplenishmentRule } from '../../../types/replenishment';
import { upStatusLabel } from '../../../utils/qcodeStatusLabels';
import type { VerdictResult } from '../../../utils/qcodeVerdict';
import { reasonLabels } from '../VerdictBadge';

type Lang = Parameters<typeof reasonLabels>[1];

/** What the export adds to each item: its verdict and what the app knows about the code. */
export interface QCodeCsvContext {
  language: Lang;
  verdictFor: (item: NexacroItemInfo) => VerdictResult;
  customNames: Record<string, string>;
  openReqsByCode: ReadonlyMap<string, RequisitionItem[]>;
  rulesByCode: ReadonlyMap<string, ReplenishmentRule[]>;
  groupByCode: ReadonlyMap<string, { name: string }>;
}

const HEADER = [
  'Item Code', 'Verdict', 'Verdict Reasons', 'Item Status', 'Catalog Group Q4', 'Model', 'Maker', 'Vendor', 'Custom Name', 'Description', 'UOM',
  'Unit Price PO USD', 'Ref Price', 'Unit Price Status', 'MOQ', 'Lead Time Days', 'On-hand Total', 'On-hand Allocation', 'On-hand Available',
  'Request Qty', 'PO Standby Qty', 'PO Remained Qty',
  'Stop PO', 'Disuse', 'Aging', 'Transfer', 'Wait Repair', 'CI', 'Open Requisition', 'Rule', 'Substitute Group',
];

const yn = (v: boolean | undefined) => (v ? 'Y' : 'N');

/** The Q-code export: one row per item, header first. */
export function qcodeCsvRows(items: NexacroItemInfo[], ctx: QCodeCsvContext): (string | number)[][] {
  return [
    HEADER,
    ...items.map((i) => {
      const verdict = ctx.verdictFor(i);
      return [
        i.item_code, verdict.verdict, reasonLabels(verdict, ctx.language).join('; '), effectiveStatus(i), i.catalog_group, i.model, i.maker,
        i.vendor_name, ctx.customNames[i.item_code] ?? '', i.description, i.uom,
        i.unit_price_po ?? '', i.unit_price_sp, i.unit_price_status_code ? upStatusLabel(i.unit_price_status_code, ctx.language) : '', i.min_order_qty || '', i.lead_time_days ?? '',
        i.onhand_qty, i.allocated_qty, i.available_qty,
        i.request_qty ?? 0, i.po_standby_qty ?? 0, i.po_remained_qty ?? 0,
        yn(i.interlock_stop_po), yn(i.interlock_disuse), yn(i.interlock_aging), yn(i.interlock_transfer), yn(i.interlock_wait_repair), yn(i.interlock_ci_flag),
        (ctx.openReqsByCode.get(i.item_code) ?? []).map((r) => r.code).join(' '), ctx.rulesByCode.get(i.item_code)?.length ?? 0,
        ctx.groupByCode.get(i.item_code)?.name ?? '',
      ];
    }),
  ];
}
