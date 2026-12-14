import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useReplenishment } from '../../../context/ReplenishmentContext';
import { hasViewState, useViewState } from '../../../hooks/useViewState';
import type { NexacroItemInfo } from '../../../data/nexacroItems';
import { itemsApi } from '../../../services/itemsApi';
import { DEFAULT_PAGE_SIZE, searchCatalogLocal } from '../../../services/catalogSearch';
import { nextSort } from '../../common/SortHeader';
import { type Verdict, type VerdictResult, verdictOf } from '../../../utils/qcodeVerdict';
import { type CodeFlags, EMPTY_FILTERS, type QCodeFilters, type SortDirection, type SortField, parseCodeList } from '../../../utils/qcodeFilters';
import type { useQCodeEmsData } from '../../../hooks/useQCodeEmsData';

/** Numeric columns start descending (largest first); text columns ascending. */
const DESC_FIRST: readonly SortField[] = ['unit_price_sp', 'onhand_qty', 'po_qty', 'interlocks'];

type StatusByCode = ReturnType<typeof useQCodeEmsData>['statusByCode'];

/** The pasted code list and the one searched; it survives a reload of the tab (sessionStorage). */
export function useCodeList() {
  const [rawInput, setRawInput] = useViewState('qcode:rawInput', '', { persist: true });
  const [submittedInput, setSubmittedInput] = useViewState('qcode:submittedInput', '', { persist: true });
  const [isOpen, setIsOpen] = useViewState('qcode:batchInputOpen', true, { persist: true });
  const parsedCodes = useMemo(() => parseCodeList(submittedInput), [submittedInput]);
  const draftCodes = useMemo(() => parseCodeList(rawInput), [rawInput]);

  /** Searches these codes and folds the box. */
  const submit = (codes: string[]) => {
    const clean = codes.join('\n');
    setRawInput(clean);
    setSubmittedInput(clean);
    setIsOpen(false);
  };
  const clear = () => {
    setRawInput('');
    setSubmittedInput('');
  };
  return { rawInput, setRawInput, submittedInput, isOpen, setIsOpen, parsedCodes, draftCodes, submit, clear };
}

export type CodeList = ReturnType<typeof useCodeList>;

/** The rows of one page when a quick verdict filter narrows the matching items. */
function quickFiltered(
  result: ReturnType<typeof searchCatalogLocal>,
  quick: 'ALL' | Verdict,
  verdictFor: (item: NexacroItemInfo) => VerdictResult,
  page: number,
  pageSize: number,
) {
  if (quick === 'ALL') return { displayedItems: result.matching, total: result.total, pageCount: result.pageCount, pageItems: result.items };
  const displayedItems = result.matching.filter((item) => verdictFor(item).verdict === quick);
  return {
    displayedItems,
    total: displayedItems.length,
    pageCount: Math.max(1, Math.ceil(displayedItems.length / Math.max(1, pageSize))),
    pageItems: displayedItems.slice(page * pageSize, (page + 1) * pageSize),
  };
}

/**
 * Keyword, sort, verdict chip and paging over the looked-up items. Paged search: only one page of
 * rows is rendered, with the same request shape as the planned catalog API.
 */
export function useQCodeResults(baseItems: NexacroItemInfo[], parsedCodes: string[], statusByCode: StatusByCode, ssoMode: boolean) {
  const { customNames, leadTimeFor } = useReplenishment();
  const [filters, setFilters] = useViewState<QCodeFilters>('qcode:filters', EMPTY_FILTERS);
  const [sortField, setSortField] = useViewState<SortField | null>('qcode:sortField', null);
  const [sortDirection, setSortDirection] = useViewState<SortDirection>('qcode:sortDirection', 'asc');
  const [quickStatusFilter, setQuickStatusFilter] = useViewState<'ALL' | Verdict>('qcode:quickStatusFilter', 'ALL');
  const [page, setPage] = useViewState('qcode:page', 0);
  const [pageSize, setPageSize] = useViewState<number>('qcode:pageSize', DEFAULT_PAGE_SIZE);
  const flags: CodeFlags = useMemo(() => ({ customName: (c) => customNames[c] }), [customNames]);

  const result = useMemo(
    () => searchCatalogLocal(baseItems, { filters, sort: sortField ? { field: sortField, direction: sortDirection } : null, page, pageSize }, flags, leadTimeFor),
    [baseItems, filters, sortField, sortDirection, page, pageSize, flags, leadTimeFor],
  );
  // Verdict per code (Stop PO blocks; no price (not UP001), disuse, red flag, refresh errors, old status warn).
  const verdictFor = useCallback((item: NexacroItemInfo): VerdictResult => verdictOf(item, statusByCode[item.item_code], ssoMode), [statusByCode, ssoMode]);
  const verdictCounts = useMemo(() => {
    const counts: Record<Verdict, number> = { OK: 0, WARNING: 0, BLOCKED: 0, UNCHECKED: 0 };
    for (const item of result.matching) counts[verdictFor(item).verdict] += 1;
    return counts;
  }, [result.matching, verdictFor]);

  // A new search starts on the first page (not on return to the screen: the page is kept).
  const pageRestored = useRef(hasViewState('qcode:page'));
  useEffect(() => {
    if (pageRestored.current) {
      pageRestored.current = false;
      return;
    }
    setPage(0);
  }, [filters, sortField, sortDirection, parsedCodes, pageSize, quickStatusFilter, setPage]);

  /** Click cycles: first direction -> opposite direction -> unsorted. */
  const handleSort = (field: SortField) => {
    const next = nextSort({ field: sortField, direction: sortDirection }, field, DESC_FIRST.includes(field));
    setSortField(next.field);
    setSortDirection(next.direction);
  };
  const resetFilters = () => {
    setFilters(EMPTY_FILTERS);
    setSortField(null);
  };
  const setKeyword = (keyword: string) => setFilters((prev) => ({ ...prev, keyword }));

  return {
    filters,
    setKeyword,
    sort: { field: sortField, direction: sortDirection },
    handleSort,
    resetFilters,
    isFilterActive: sortField !== null || filters.keyword !== '',
    quickStatusFilter,
    setQuickStatusFilter,
    setPage,
    setPageSize,
    result,
    verdictFor,
    verdictCounts,
    ...quickFiltered(result, quickStatusFilter, verdictFor, page, pageSize),
  };
}

export type QCodeResults = ReturnType<typeof useQCodeResults>;

/** Selected codes; the header checkbox selects the rows of the page. */
export function useQCodeSelection(pageItems: NexacroItemInfo[], displayedItems: NexacroItemInfo[]) {
  const [selected, setSelected] = useViewState<Set<string>>('qcode:selectedCodes', new Set());
  const toggle = (code: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  const isAllSelected = pageItems.length > 0 && pageItems.every((i) => selected.has(i.item_code));
  const allMatchingSelected = displayedItems.length > 0 && selected.size >= displayedItems.length && displayedItems.every((i) => selected.has(i.item_code));
  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      pageItems.forEach((i) => (isAllSelected ? next.delete(i.item_code) : next.add(i.item_code)));
      return next;
    });
  return { selected, setSelected, toggle, isAllSelected, allMatchingSelected, toggleAll };
}

export type QCodeSelection = ReturnType<typeof useQCodeSelection>;

/** SSO mode: thumbnail of each code of the page whose FDM drawings are already kept. */
export function useDrawingThumbs(ssoMode: boolean, pageItems: NexacroItemInfo[], previewOpen: boolean) {
  const { getToken } = useAuth();
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  // Kept drawings of the page, read again when the image preview closes (opening it keeps them).
  const pageCodesKey = pageItems.map((i) => i.item_code).join(',');
  useEffect(() => {
    if (!ssoMode || previewOpen || !pageCodesKey) return undefined;
    const token = getToken();
    if (!token) return undefined;
    let alive = true;
    itemsApi
      .drawingThumbs(token, pageCodesKey.split(','))
      .then((res) => alive && setThumbs((prev) => ({ ...prev, ...res.thumbs })))
      // Thumbnails are decoration: without them the rows show no picture, and the drawing preview reports FDM errors.
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [ssoMode, pageCodesKey, previewOpen, getToken]);
  const addThumb = (code: string, url: string) => setThumbs((prev) => ({ ...prev, [code]: url }));
  return { thumbs, addThumb };
}
