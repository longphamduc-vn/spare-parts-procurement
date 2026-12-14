/**
 * Catalog search for the Q-Code lookup.
 *
 * Runs in the browser for now, over the catalog bundled with the app. The request and
 * result have the shape planned for the backend (GET /api/v1/catalog/items, see
 * docs/catalog-search-api.md), so the screen can switch to the API without changing:
 * filters and sort go to the server, one page comes back with the total count.
 */
import type { NexacroItemInfo } from '../data/nexacroItems';
import { CodeFlags, QCodeFilters, SortDirection, SortField, filterItems, sortItems } from '../utils/qcodeFilters';

export const PAGE_SIZES = [50, 100, 200, 500] as const;
export const DEFAULT_PAGE_SIZE = 100;

export interface CatalogSearchRequest {
  filters: QCodeFilters;
  sort: { field: SortField; direction: SortDirection } | null;
  /** 0-based page. The API will use a cursor; a page number is enough while it runs locally. */
  page: number;
  pageSize: number;
}

export interface CatalogSearchResult {
  /** The rows of the requested page only. */
  items: NexacroItemInfo[];
  /** Number of matching items. */
  total: number;
  /** Page actually returned (clamped to the last page). */
  page: number;
  pageSize: number;
  pageCount: number;
  /**
   * Every matching item, for "select all matching" and the CSV export. Local only: the API
   * will run bulk actions and exports by query on the server instead of returning all rows.
   */
  matching: NexacroItemInfo[];
}

export function searchCatalogLocal(
  source: readonly NexacroItemInfo[],
  req: CatalogSearchRequest,
  flags: CodeFlags,
  leadTime?: (code: string) => number | undefined,
): CatalogSearchResult {
  const filtered = filterItems(source, req.filters, flags);
  const matching = req.sort ? sortItems(filtered, req.sort.field, req.sort.direction, leadTime) : filtered;
  const pageSize = Math.max(1, req.pageSize);
  const pageCount = Math.max(1, Math.ceil(matching.length / pageSize));
  const page = Math.min(Math.max(0, req.page), pageCount - 1);
  return {
    items: matching.slice(page * pageSize, (page + 1) * pageSize),
    total: matching.length,
    page,
    pageSize,
    pageCount,
    matching,
  };
}
