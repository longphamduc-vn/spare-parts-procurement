import { describe, expect, it } from 'vitest';
import { NEXACRO_ITEMS_DB, NexacroItemInfo } from '../data/nexacroItems';
import { fulfilmentOptions } from './fulfilment';
import type { SubstituteOption } from './substitutes';

const BASE = NEXACRO_ITEMS_DB['QCAC06726'];
const item = (o: Partial<NexacroItemInfo> = {}): NexacroItemInfo => ({
  ...BASE,
  item_code: 'A',
  uom: 'EA',
  unit_price_sp: 100,
  unit_price_spr: 0,
  transfer_qty: 0,
  wait_repair_qty: 0,
  interlock_stop_po: false,
  interlock_disuse: false,
  ...o,
});
const req = { quantity: 10, estimatedPrice: 100, unit: 'EA' };
const byId = (opts: ReturnType<typeof fulfilmentOptions>) => Object.fromEntries(opts.map((o) => [o.id, o]));

describe('fulfilmentOptions', () => {
  it('offers only a new purchase when EMS has no stock, repair price or substitute', () => {
    const o = byId(fulfilmentOptions(req, item(), [], 21));
    expect(o.PURCHASE_NEW).toMatchObject({ available: true, cost: 1000, savings: 0, leadTime: '21 days' });
    expect([o.WH_TRANSFER.available, o.WORKSHOP_REPAIR.available, o.CI_SUBSTITUTE.available]).toEqual([false, false, false]);
    expect(o.WH_TRANSFER.basis).toBe('No transferable WH2 stock in EMS');
  });

  it('counts savings only for the quantity WH2 and the repair bay can cover', () => {
    const o = byId(fulfilmentOptions(req, item({ transfer_qty: 4, wait_repair_qty: 20, unit_price_spr: 30 }), []));
    expect(o.WH_TRANSFER).toMatchObject({ available: true, coveredQty: 4, cost: 0, savings: 400 });
    expect(o.WH_TRANSFER.basis).toMatch(/6 EA still to purchase/);
    expect(o.WORKSHOP_REPAIR).toMatchObject({ available: true, coveredQty: 10, cost: 300, savings: 700 });
  });

  it('needs a repair price before repair counts, and a substitute with stock', () => {
    expect(byId(fulfilmentOptions(req, item({ wait_repair_qty: 5 }), [])).WORKSHOP_REPAIR.basis).toMatch(/no repair price/);
    const subs: SubstituteOption[] = [
      { code: 'B', relation: 'GROUP', item: item({ item_code: 'B', available_qty: 0 }), blocked: false },
      { code: 'C', relation: 'CI', item: item({ item_code: 'C', available_qty: 3 }), blocked: false },
      { code: 'D', relation: 'EOL', item: item({ item_code: 'D', available_qty: 50 }), blocked: true },
    ];
    expect(byId(fulfilmentOptions(req, item(), subs)).CI_SUBSTITUTE).toMatchObject({ available: true, coveredQty: 3, savings: 300 });
  });

  it('refuses a new purchase under a Stop PO interlock and uses the approved quantity', () => {
    const o = byId(fulfilmentOptions({ ...req, approvedQuantity: 2 }, item({ interlock_stop_po: true, transfer_qty: 5 }), []));
    expect(o.PURCHASE_NEW).toMatchObject({ available: false, cost: 0 });
    expect(o.WH_TRANSFER).toMatchObject({ coveredQty: 2, savings: 200 });
  });
});
