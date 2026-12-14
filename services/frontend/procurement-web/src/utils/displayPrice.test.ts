import { describe, expect, it } from 'vitest';
import { NEXACRO_ITEMS_DB, type NexacroItemInfo } from '../data/nexacroItems';
import type { ItemStatus } from '../services/itemsApi';
import { displayPrice } from './displayPrice';

const item = (o: Partial<NexacroItemInfo>): NexacroItemInfo => ({ ...NEXACRO_ITEMS_DB['QCAC06726'], ...o });
const sites = (price_by_site: Record<string, number>) => ({ price_by_site, own_site: 'S05', lowest_unit_price_org: '' }) as unknown as ItemStatus;

describe('displayPrice', () => {
  it('shows the registered price for UP001', () => {
    expect(displayPrice(item({ unit_price_status_code: 'UP001', unit_price_po: 12, unit_price_sp: 10 }), null, true)).toEqual({ usd: 12, source: 'REGISTERED' });
  });

  it('falls back to the reference price when there is no registered price', () => {
    expect(displayPrice(item({ unit_price_status_code: 'UP004', unit_price_po: null, unit_price_sp: 9 }), null, true)).toEqual({ usd: 9, source: 'REFERENCE' });
  });

  it('then to the lowest price of another site, never our own', () => {
    const st = sites({ S05: 1, B20: 7, C30: 5 });
    expect(displayPrice(item({ unit_price_status_code: 'UP005', unit_price_po: null, unit_price_sp: 0 }), st, true)).toEqual({ usd: 5, source: 'OTHER_SITE', org: 'C30' });
  });

  it('is null (shown as a dash) when nothing is known', () => {
    expect(displayPrice(item({ unit_price_status_code: 'UP005', unit_price_po: null, unit_price_sp: 0 }), sites({ S05: 3 }), true)).toBeNull();
  });
});
