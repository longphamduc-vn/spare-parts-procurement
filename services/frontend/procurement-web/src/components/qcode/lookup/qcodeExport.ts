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
  'item_code', 'verdict', 'verdict_reasons', 'item_status', 'catalog_group_Q4', 'model', 'maker', 'vendor', 'custom_name', 'description', 'uom',
  'unit_price_po_usd', 'ref_price', 'unit_price_status', 'moq', 'lead_time_days', 'onhand_total', 'onhand_allocation', 'onhand_available',
  'request_qty', 'po_standby_qty', 'po_remained_qty',
  'stop_po', 'disuse', 'aging', 'transfer', 'wait_repair', 'ci', 'open_requisition', 'rule', 'substitute_group',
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
