/** Codes of one search already sent to the EMS batch refresh (Part lookup). */
export interface AutoRefreshState {
  /** The searched code list, as one key. */
  list: string;
  codes: string[];
}

export const NO_AUTO_REFRESH: AutoRefreshState = { list: '', codes: [] };

/**
 * The next batch a search sends to EMS on its own, or null when nothing is left. A search reads
 * each of its codes once: coming back to the screen or reloading the same list sends nothing
 * ("Refresh prices" is the way to read again). Found codes outside the searched list (the previous
 * search, still shown for one render) are never sent.
 */
export function nextAutoRefresh(
  searched: string[],
  found: string[],
  state: AutoRefreshState,
  max: number,
): { codes: string[]; state: AutoRefreshState } | null {
  const list = searched.join(',');
  const sent = new Set(state.list === list ? state.codes : []);
  const inList = new Set(searched);
  const codes = [...new Set(found)].filter((c) => inList.has(c) && !sent.has(c)).slice(0, max);
  if (codes.length === 0) return null;
  return { codes, state: { list, codes: [...sent, ...codes] } };
}
