/**
 * Signed in, the items the app shows come from procurement-api (docs/sso-simulation-and-api-data-plan.md,
 * step 7): the codes in use (requisitions, rules, cart, substitute groups) that the app does not
 * know yet are read with POST /api/v1/items/check (catalogue + stored status; a code missing
 * from the catalogue is read from EMS once) and registered for `lookupQCode`.
 */
import { NEXACRO_ITEMS_DB, registerItems } from '../data/nexacroItems';
import type { PurchasePrepItem, ReplenishmentRule, RequisitionItem, SubstituteGroup } from '../types';
import type { ItemCheckResult } from './itemsApi';
import { toItemInfo } from './qcodeSource';

/** Codes per /items/check call (the API takes up to 400). */
export const CHECK_BATCH = 200;
const Q_CODE = /^[A-Z0-9][A-Z0-9-]{3,29}$/;

export interface CodeSources {
  requisitions?: RequisitionItem[];
  rules?: ReplenishmentRule[];
  cart?: PurchasePrepItem[];
  groups?: SubstituteGroup[];
}

/** Item codes the data refers to, upper-cased, without repeats or non-codes (REQ-... numbers). */
export function codesInUse({ requisitions = [], rules = [], cart = [], groups = [] }: CodeSources): string[] {
  const raw = [
    ...requisitions.flatMap((r) => [r.itemCode, r.code, r.substituteCode]),
    ...rules.map((r) => r.itemCode),
    ...cart.flatMap((l) => [l.itemCode, l.substituteCode, l.ruleCode]),
    ...groups.flatMap((g) => g.codes),
  ];
  const out = new Set<string>();
  for (const c of raw) {
    const code = c?.trim().toUpperCase();
    if (code && !code.startsWith('REQ-') && Q_CODE.test(code)) out.add(code);
  }
  return [...out];
}

/** Reads the codes not known yet, each once per session (a failed batch is tried again later). */
export class ItemLoader {
  private readonly asked = new Set<string>();

  constructor(private readonly check: (codes: string[]) => Promise<ItemCheckResult>) {}

  async load(codes: string[]): Promise<void> {
    const missing = codes.filter((c) => !NEXACRO_ITEMS_DB[c] && !this.asked.has(c));
    for (let i = 0; i < missing.length; i += CHECK_BATCH) {
      const batch = missing.slice(i, i + CHECK_BATCH);
      batch.forEach((c) => this.asked.add(c));
      try {
        const res = await this.check(batch);
        registerItems(res.items.map((item) => toItemInfo(item)));
      } catch (err) {
        batch.forEach((c) => this.asked.delete(c));
        throw err;
      }
    }
  }
}
