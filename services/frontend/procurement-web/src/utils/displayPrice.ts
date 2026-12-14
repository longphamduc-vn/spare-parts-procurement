import type { NexacroItemInfo } from '../data/nexacroItems';
import type { ItemStatus } from '../services/itemsApi';
import { sitePriceRows } from '../services/qcodeSource';
import { hasPrice } from './qcodeVerdict';

/** Where a shown price comes from: our registered price, the EMS reference price, or another site's price. */
export type PriceSource = 'REGISTERED' | 'REFERENCE' | 'OTHER_SITE';

export interface DisplayPrice {
  usd: number;
  source: PriceSource;
  /** The site (legal entity) of an OTHER_SITE price. */
  org?: string;
}

/**
 * The price to show for a code, never "no price": the registered price (UP001), else the reference
 * price, else the lowest price another site pays, else null (shown as "—").
 * With SSO data `unit_price_sp` is the reference price and the registered one is `unit_price_po`;
 * sample data has only `unit_price_sp`.
 */
export function displayPrice(item: NexacroItemInfo, status: ItemStatus | null | undefined, ssoMode: boolean): DisplayPrice | null {
  const registered = item.unit_price_po ?? (ssoMode ? null : item.unit_price_sp);
  if (hasPrice(item.unit_price_status_code) && registered != null && registered > 0) return { usd: registered, source: 'REGISTERED' };
  if (item.unit_price_sp > 0) return { usd: item.unit_price_sp, source: 'REFERENCE' };
  const other = sitePriceRows(status)
    .filter((r) => !r.isOwn && r.usd > 0)
    .sort((a, b) => a.usd - b.usd)[0];
  return other ? { usd: other.usd, source: 'OTHER_SITE', org: other.org } : null;
}
