import type { EmNoRecord } from '../types/equipment';
import type { QuoteSpec, RequisitionItem } from '../types/requisition';

/** Choices of "Standard item or special spec" (labels: `quoteOnly.spec.specOrderOption.<id>`). */
export const SPEC_ORDERS: readonly NonNullable<QuoteSpec['specOrder']>[] = ['STANDARD', 'SPECIAL'];

/** Where the machine stands, read from its EM No: factory, floor and line. */
export function emNoLocation(em: Pick<EmNoRecord, 'factory' | 'floor' | 'line'> | undefined): string {
  if (!em) return '';
  return [em.factory, em.floor && `${em.floor}F`, em.line].filter(Boolean).join(', ');
}

/** The quote spec a requisition carries: typed values first, else the EM No's maker and location. */
export function quoteSpecFor(spec: QuoteSpec | undefined, em: EmNoRecord | undefined): QuoteSpec {
  const typed = spec ?? {};
  return {
    ...typed,
    equipmentMaker: typed.equipmentMaker || em?.maker || undefined,
    location: typed.location || emNoLocation(em) || undefined,
  };
}

/**
 * The Vietnamese description an earlier quote request gave the same code (the newest), so it is
 * not asked again: one code is one part.
 */
export function earlierViDescription(reqs: readonly RequisitionItem[], itemCode: string): QuoteSpec | undefined {
  const withText = reqs.filter((r) => (r.itemCode ?? r.code) === itemCode && r.quoteSpec?.viDescription?.trim());
  const newest = [...withText].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!newest?.quoteSpec) return undefined;
  const { viDescription, viSource, viLinks } = newest.quoteSpec;
  return { viDescription, viSource, viLinks };
}
