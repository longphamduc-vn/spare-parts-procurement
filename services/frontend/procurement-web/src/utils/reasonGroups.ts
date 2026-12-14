/**
 * Reason groups: the main reasons LEC sorts the requisitions into for the monthly appraisal,
 * read from what the requestor wrote (problem, current situation, urgent reason). Requestors give
 * many different reasons, so there is no list defined beforehand: LEC names a group when it is
 * needed, and the groups in use are the ones on the requisitions. The requestor's demand reason
 * (BM, MP, Setup…) stays as entered.
 */

/** Not grouped yet, in the overview, the filters and the leader review. */
export const NO_GROUP = 'NONE';

/** Groups in use on the requisitions, the most used first. */
export function usedGroups(reqs: readonly { reasonGroup?: string }[]): string[] {
  const n = new Map<string, number>();
  for (const r of reqs) if (r.reasonGroup) n.set(r.reasonGroup, (n.get(r.reasonGroup) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([g]) => g);
}

/**
 * A typed group name, tidied: spaces trimmed and collapsed, and the spelling of a group already
 * in use when it is the same name in other case ("wear part" joins "Wear part").
 */
export function normalizeGroup(input: string, existing: readonly string[]): string {
  const name = input.trim().replace(/\s+/g, ' ');
  return existing.find((g) => g.toLowerCase() === name.toLowerCase()) ?? name;
}

/** What the requestor wrote, in one line: problem, current situation, urgent reason. */
export function requestorText(r: { problemDescription?: string; currentSituation?: string; urgent?: boolean; urgentReason?: string }): string {
  return [r.problemDescription, r.currentSituation, r.urgent ? `URGENT: ${r.urgentReason ?? ''}` : '']
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(' · ');
}
