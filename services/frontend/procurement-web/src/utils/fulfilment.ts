import type { NexacroItemInfo } from '../data/nexacroItems';
import type { RequisitionItem } from '../types/requisition';
import type { SubstituteOption } from './substitutes';
import { isPurchaseBlocked } from './substitutes';

export type FulfilmentStrategy = NonNullable<RequisitionItem['procurementStrategy']>;

/** One way to cover a requisition, computed from the catalog (EMS) data of the item. */
export interface FulfilmentOption {
  id: FulfilmentStrategy;
  name: string;
  /** False when the data shows the option cannot be used (no WH2 stock, no repair price...). */
  available: boolean;
  /** Quantity this option covers; the rest still has to be purchased. */
  coveredQty: number;
  /** Cost of the covered quantity. */
  cost: number;
  /** Purchase cost avoided compared with buying the covered quantity new. */
  savings: number;
  leadTime: string;
  /** What the numbers are based on, or why the option is not available. */
  basis: string;
}

/**
 * Purchase new, WH2 transfer, workshop repair or a substitute code, based on what EMS knows:
 * transferable WH2 stock, wait-repair stock with a repair price (SPR) and substitutes in stock.
 * Nothing is assumed: an option without data is shown as not available.
 */
export function fulfilmentOptions(
  req: Pick<RequisitionItem, 'quantity' | 'approvedQuantity' | 'estimatedPrice' | 'unit'>,
  item: NexacroItemInfo | null,
  substitutes: readonly SubstituteOption[],
  leadTimeDays?: number,
): FulfilmentOption[] {
  const qty = req.approvedQuantity ?? req.quantity;
  const price = item?.unit_price_sp || req.estimatedPrice;
  const unit = item?.uom ?? req.unit;
  const blocked = item ? isPurchaseBlocked(item) : false;

  const transfer = Math.min(qty, Math.max(0, item?.transfer_qty ?? 0));
  const repairStock = Math.max(0, item?.wait_repair_qty ?? 0);
  const repairPrice = item?.unit_price_spr ?? 0;
  const repair = repairPrice > 0 ? Math.min(qty, repairStock) : 0;
  const sub = substitutes
    .filter((s) => !s.blocked && s.item && s.item.available_qty > 0)
    .sort((a, b) => b.item!.available_qty - a.item!.available_qty)[0];
  const subQty = sub ? Math.min(qty, sub.item!.available_qty) : 0;
  const rest = (covered: number) => (covered < qty ? `; ${qty - covered} ${unit} still to purchase` : '');

  return [
    {
      id: 'PURCHASE_NEW',
      name: 'Purchase new (PO)',
      available: !blocked,
      coveredQty: blocked ? 0 : qty,
      cost: blocked ? 0 : price * qty,
      savings: 0,
      leadTime: leadTimeDays !== undefined ? `${leadTimeDays} days` : 'Lead time not set',
      basis: blocked ? 'Stop PO / Disuse interlock: a new PO is refused' : `${qty} ${unit} × $${price.toFixed(2)}`,
    },
    {
      id: 'WH_TRANSFER',
      name: 'WH2 transfer',
      available: transfer > 0,
      coveredQty: transfer,
      cost: 0,
      savings: price * transfer,
      leadTime: '1 - 2 days',
      basis: transfer > 0 ? `WH2 has ${item!.transfer_qty} ${unit} to transfer${rest(transfer)}` : 'No transferable WH2 stock in EMS',
    },
    {
      id: 'WORKSHOP_REPAIR',
      name: 'Workshop repair',
      available: repair > 0,
      coveredQty: repair,
      cost: repairPrice * repair,
      savings: Math.max(0, price - repairPrice) * repair,
      leadTime: '3 - 5 days',
      basis:
        repair > 0
          ? `${repairStock} ${unit} waiting for repair at $${repairPrice.toFixed(2)} (SPR)${rest(repair)}`
          : repairStock > 0
            ? `${repairStock} ${unit} waiting for repair, but no repair price (SPR) in EMS`
            : 'No wait-repair stock in EMS',
    },
    {
      id: 'CI_SUBSTITUTE',
      name: 'Substitute code',
      available: subQty > 0,
      coveredQty: subQty,
      cost: 0,
      savings: price * subQty,
      leadTime: 'From stock',
      basis: sub ? `${sub.code} has ${sub.item!.available_qty} ${sub.item!.uom} available${rest(subQty)}` : 'No substitute code with stock',
    },
  ];
}
