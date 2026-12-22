import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useReplenishmentStore } from '../hooks/useReplenishmentStore';
import { useStableActions } from '../hooks/useStableActions';
import { useProcurement } from './ProcurementContext';
import { ApiError } from '../services/procurementApi';
import { itemsVersion as currentItemsVersion, lookupQCode, subscribeItems } from '../data/nexacroItems';
import { ItemLoader, codesInUse } from '../services/itemRegistry';
import { itemsApi } from '../services/itemsApi';
import type { ProcessType } from '../types/equipment';
import type { Priority, RequisitionItem, RequisitionStatus } from '../types/requisition';
import type {
  PrepLineFields,
  PrepSource,
  PurchasePrepItem,
  ReplenishmentRule,
  ReplenishmentSuggestion,
  SubstituteGroup,
} from '../types/replenishment';
import { SuggestionContext, buildSuggestions, mergeCustomName, periodicSchedule } from '../utils/replenishment';
import { withKnownTeam } from '../utils/currentScope';
import { indexGroups } from '../utils/substitutes';
import { OpenRequisitionScope, linesOf, needsQuote } from '../utils/purchasePrep';
import { isQuoteOnly, quoteOnlyFields } from '../utils/requisitionPurpose';
import { quoteSpecFor } from '../utils/quoteSpec';
import { REASON_FOR_SOURCE, purchaseReasonOf } from '../utils/purchaseReasons';
import { leadTimeDates, withLeadTimeDates } from '../utils/progress';

/** Requisitions in these states no longer count as "open". */
const CLOSED_STATUSES: readonly RequisitionStatus[] = ['REJECTED', 'FULFILLED', 'WITHDRAWN', 'QUOTED'];

export interface CartEntry {
  itemCode: string;
  quantity?: number;
  source?: PrepSource;
  /** Rule that produced the line; its team and process become the line's defaults. */
  ruleId?: string;
  /** Code of that rule, when a substitute is bought instead. */
  ruleCode?: string;
  team?: string;
  fields?: PrepLineFields;
}

export interface SubmitResult {
  batchId: string;
  codes: string[];
}

/** What the screens read: changes when the data changes. */
interface ReplenishmentData {
  /** Changes when items are added to `lookupQCode` (read from procurement-api once signed in). */
  itemsVersion: number;
  /** Read from procurement-api the items of codes the app does not know yet; null signed out. */
  loadItems: ((codes: string[]) => Promise<void>) | null;
  /** Last error reading or saving replenishment data on procurement-api (signed in), else null. */
  replenishmentError: string | null;
  customNames: Record<string, string>;
  getDisplayName: (code: string, fallback: string) => string;
  leadTimeFor: (code: string) => number | undefined;
  leadTimes: Record<string, number>;
  teamName: (teamId: string | undefined) => string;
  rules: ReplenishmentRule[];
  ruleById: ReadonlyMap<string, ReplenishmentRule>;
  rulesByCode: ReadonlyMap<string, ReplenishmentRule[]>;
  groups: SubstituteGroup[];
  groupByCode: ReadonlyMap<string, SubstituteGroup>;
  suggestionContext: SuggestionContext;
  suggestions: ReplenishmentSuggestion[];
  actionableCount: number;
  cart: PurchasePrepItem[];
  cartCodes: ReadonlySet<string>;
  cartCountByCode: ReadonlyMap<string, number>;
  openReqsByCode: ReadonlyMap<string, RequisitionItem[]>;
  openRequisitionScopes: readonly OpenRequisitionScope[];
}

/** What the screens call: one object for the whole session (useStableActions). */
interface ReplenishmentActions {
  setCustomName: (code: string, name: string) => void;
  /** Add a team's own name to the shared one ("A / B"); sets it when there is none. */
  addCustomName: (code: string, name: string) => void;
  setLeadTimes: (entries: Record<string, number | undefined>) => void;
  upsertRules: (rules: ReplenishmentRule[]) => void;
  removeRules: (ids: string[]) => void;
  setRulesPaused: (ids: string[], paused: boolean) => void;
  replaceRulesAndGroups: (rules: ReplenishmentRule[], groups: SubstituteGroup[]) => void;
  saveGroup: (group: SubstituteGroup) => void;
  saveGroups: (groups: SubstituteGroup[]) => void;
  removeGroup: (id: string) => void;
  snooze: (ruleId: string, days: number) => void;
  skipCycle: (ruleId: string) => void;
  addToCart: (entries: CartEntry[]) => { added: string[]; skipped: string[] };
  duplicateCartLine: (id: string) => void;
  updateCartLine: (id: string, patch: Partial<PurchasePrepItem>) => void;
  setCart: (lines: PurchasePrepItem[]) => void;
  removeFromCart: (ids: string[]) => void;
  /** Each line becomes a requisition of its own purpose (purchase, or quote only). */
  submitCart: (ids: string[]) => SubmitResult;
}

type ReplenishmentContextType = ReplenishmentData & ReplenishmentActions;

const ReplenishmentDataContext = createContext<ReplenishmentData | undefined>(undefined);
const ReplenishmentActionsContext = createContext<ReplenishmentActions | undefined>(undefined);

/** Short unique id for client-side records (rules, cart lines, groups, batches). */
export function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export const ReplenishmentProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { requisitions, addRequisition, currentUser, demandReasons, currentProcess, currentTeam, teamsList, emNoList } = useProcurement();
  const {
    customNames, setCustomNames, leadTimes, setLeadTimesState, rules, setRules, groups, setGroups,
    cart, setCartState, snoozedUntil, setSnoozedUntil, replenishmentError, setReplenishmentError,
    signedInAs, getToken,
  } = useReplenishmentStore(currentTeam);

  // Cart lines of a team Settings no longer has go to the current team (the line has no team picker).
  const teamIds = useMemo(() => teamsList.map((tm) => tm.id), [teamsList]);
  useEffect(() => {
    if (withKnownTeam(cart, teamIds, currentTeam) !== cart) setCartState((prev) => withKnownTeam(prev, teamIds, currentTeam));
  }, [cart, teamIds, currentTeam, setCartState]);

  // Signed in, the items of the codes in use come from procurement-api (services/itemRegistry.ts).
  const [itemsVersion, setItemsVersion] = useState(currentItemsVersion);
  useEffect(() => subscribeItems(() => setItemsVersion(currentItemsVersion())), []);
  const itemLoaderRef = useRef<ItemLoader | null>(null);
  if (!itemLoaderRef.current) {
    itemLoaderRef.current = new ItemLoader((codes) => {
      const token = getToken();
      if (!token) return Promise.reject(new ApiError(401, 'SESSION_INVALID', 'Not signed in to procurement-api.'));
      return itemsApi.check(token, codes);
    });
  }
  useEffect(() => {
    if (!signedInAs) return;
    const codes = codesInUse({ requisitions, rules, cart, groups });
    itemLoaderRef.current!.load(codes).catch((err) =>
      setReplenishmentError(`Items not read: ${err instanceof ApiError ? err.detail : String(err)}`));
  }, [signedInAs, requisitions, rules, cart, groups, setReplenishmentError]);

  const loadItems = useMemo(
    () => (signedInAs ? (codes: string[]) => itemLoaderRef.current!.load(codes) : null),
    [signedInAs],
  );

  const teamName = useCallback(
    (teamId: string | undefined) => (teamId ? teamsList.find((t) => t.id === teamId)?.name ?? teamId : '—'),
    [teamsList],
  );

  const ruleById = useMemo(() => new Map(rules.map((r) => [r.id, r])), [rules]);
  const rulesByCode = useMemo(() => {
    const map = new Map<string, ReplenishmentRule[]>();
    rules.forEach((r) => map.set(r.itemCode, [...(map.get(r.itemCode) ?? []), r]));
    return map;
  }, [rules]);
  const groupByCode = useMemo(() => indexGroups(groups), [groups]);
  const cartCodes = useMemo(() => new Set(cart.map((l) => l.itemCode)), [cart]);
  const cartCountByCode = useMemo(() => {
    const map = new Map<string, number>();
    cart.forEach((l) => map.set(l.itemCode, (map.get(l.itemCode) ?? 0) + 1));
    return map;
  }, [cart]);

  const { openReqsByCode, openQtyByCode, openRequisitionScopes } = useMemo(() => {
    const byCode = new Map<string, RequisitionItem[]>();
    const qty = new Map<string, number>();
    const scopes: OpenRequisitionScope[] = [];
    for (const r of requisitions) {
      const code = r.itemCode;
      // A quote-only requisition buys nothing: it does not make a code "already requested".
      if (!code || CLOSED_STATUSES.includes(r.status) || isQuoteOnly(r)) continue;
      byCode.set(code, [...(byCode.get(code) ?? []), r]);
      qty.set(code, (qty.get(code) ?? 0) + (r.approvedQuantity ?? r.quantity));
      // Older requisitions have no team id; match their department label to a team.
      const team = r.team ?? teamsList.find((t) => t.name === r.department)?.id;
      scopes.push({
        itemCode: code,
        team,
        processStep: r.processStep as ProcessType | undefined,
        ruleId: r.ruleId,
        code: r.code,
        quantity: r.approvedQuantity ?? r.quantity,
        status: r.status,
      });
    }
    return { openReqsByCode: byCode, openQtyByCode: qty, openRequisitionScopes: scopes };
  }, [requisitions, teamsList]);

  const suggestionContext = useMemo<SuggestionContext>(
    () => ({
      now: new Date(),
      lookup: lookupQCode,
      groups,
      rules,
      prepLines: cart.map((l) => ({ itemCode: l.itemCode, team: l.team, processStep: l.processStep, ruleId: l.ruleId })),
      openRequisitions: openRequisitionScopes,
      openQtyByCode,
      snoozedUntil,
    }),
    // itemsVersion: `lookup` answers more once items are read from procurement-api.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, rules, cart, openRequisitionScopes, openQtyByCode, snoozedUntil, itemsVersion],
  );

  const suggestions = useMemo(() => buildSuggestions(rules, suggestionContext), [rules, suggestionContext]);
  const actionableCount = useMemo(
    () => suggestions.filter((s) => s.urgency !== 'UPCOMING' && !s.inPrepList && !s.hasOpenRequisition).length,
    [suggestions],
  );

  const getDisplayName = useCallback((code: string, fallback: string) => customNames[code] || fallback, [customNames]);

  const setCustomName = useCallback(
    (code: string, name: string) => {
      setCustomNames((prev) => {
        const next = { ...prev };
        if (name.trim()) next[code] = name.trim();
        else delete next[code];
        return next;
      });
    },
    [setCustomNames],
  );

  const addCustomName = useCallback(
    (code: string, name: string) => {
      if (!name.trim()) return;
      setCustomNames((prev) => ({ ...prev, [code]: mergeCustomName(prev[code], name) }));
    },
    [setCustomNames],
  );

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const leadTimeFor = useCallback((code: string) => lookupQCode(code)?.lead_time_days ?? leadTimes[code], [leadTimes, itemsVersion]);

  const setLeadTimes = useCallback(
    (entries: Record<string, number | undefined>) => {
      setLeadTimesState((prev) => {
        const next = { ...prev };
        for (const [code, days] of Object.entries(entries)) {
          if (days === undefined || !(days > 0)) delete next[code];
          else next[code] = Math.round(days);
        }
        return next;
      });
    },
    [setLeadTimesState],
  );

  const upsertRules = useCallback(
    (incoming: ReplenishmentRule[]) => {
      setRules((prev) => {
        const map = new Map(prev.map((r) => [r.id, r]));
        incoming.forEach((r) => map.set(r.id, r));
        return [...map.values()];
      });
    },
    [setRules],
  );

  const removeRules = useCallback(
    (ids: string[]) => {
      const drop = new Set(ids);
      setRules((prev) => prev.filter((r) => !drop.has(r.id)));
    },
    [setRules],
  );

  const setRulesPaused = useCallback(
    (ids: string[], paused: boolean) => {
      const target = new Set(ids);
      const now = new Date().toISOString();
      setRules((prev) => prev.map((r) => (target.has(r.id) ? { ...r, paused, updatedAt: now } : r)));
    },
    [setRules],
  );

  const replaceRulesAndGroups = useCallback(
    (nextRules: ReplenishmentRule[], nextGroups: SubstituteGroup[]) => {
      setRules(nextRules);
      setGroups(nextGroups);
    },
    [setRules, setGroups],
  );

  const saveGroups = useCallback(
    (incoming: SubstituteGroup[]) => {
      setGroups((prev) => {
        const map = new Map(prev.map((g) => [g.id, g]));
        incoming.forEach((g) => map.set(g.id, g));
        return [...map.values()];
      });
    },
    [setGroups],
  );
  const saveGroup = useCallback((group: SubstituteGroup) => saveGroups([group]), [saveGroups]);
  const removeGroup = useCallback((id: string) => setGroups((prev) => prev.filter((g) => g.id !== id)), [setGroups]);

  const snooze = useCallback(
    (ruleId: string, days: number) => {
      const until = new Date(Date.now() + days * 86400000).toISOString();
      setSnoozedUntil((prev) => ({ ...prev, [ruleId]: until }));
    },
    [setSnoozedUntil],
  );

  /** Treat the current cycle as handled: the next one is counted from its due date. */
  const skipCycle = useCallback(
    (ruleId: string) => {
      const now = new Date();
      setRules((prev) =>
        prev.map((r) => {
          if (r.id !== ruleId || !r.periodic) return r;
          const { nextDueAt } = periodicSchedule(r.periodic.lastOrderedAt, r.periodic.intervalDays, now);
          return { ...r, periodic: { ...r.periodic, lastOrderedAt: nextDueAt }, updatedAt: now.toISOString() };
        }),
      );
    },
    [setRules],
  );

  // The buyer adjusts the dates; a line with none starts from its lead time.
  useEffect(() => {
    if (withLeadTimeDates(cart, leadTimeFor) !== cart) setCartState((prev) => withLeadTimeDates(prev, leadTimeFor));
  }, [cart, leadTimeFor, setCartState]);

  const addToCart = useCallback(
    (entries: CartEntry[]) => {
      const added: string[] = [];
      const skipped: string[] = [];
      const now = new Date().toISOString();
      const fresh: PurchasePrepItem[] = [];
      for (const e of entries) {
        // A rule's suggestion goes into the cart once; manual lines may repeat a code.
        if (e.ruleId && (cart.some((l) => l.ruleId === e.ruleId) || fresh.some((l) => l.ruleId === e.ruleId))) {
          skipped.push(e.itemCode);
          continue;
        }
        const item = lookupQCode(e.itemCode);
        const rule = e.ruleId ? ruleById.get(e.ruleId) : undefined;
        const demandType = e.fields?.demandType ?? rule?.demandType;
        const reason = demandReasons.find((r) => r.code === demandType);
        const source = e.source ?? 'MANUAL';
        // A line from a replenishment trigger starts with its restock reason.
        const purchaseReason = e.fields?.purchaseReason ?? REASON_FOR_SOURCE[source];
        // A suggestion that buys a substitute of the rule's code records which code it replaces.
        const replaces = e.ruleCode && e.ruleCode !== e.itemCode ? e.ruleCode : undefined;
        const id = newId('line');
        fresh.push({
          processStep: rule?.processStep ?? currentProcess,
          lineRunningStatus: 'NORMAL',
          ...leadTimeDates(leadTimeFor(e.itemCode)),
          ...(replaces ? { substituteType: 'GROUP' as const, substituteCode: replaces, substituteReason: `Suggested instead of ${replaces}` } : {}),
          // Fields left undefined keep the defaults above (lead-time dates, process).
          ...Object.fromEntries(Object.entries(e.fields ?? {}).filter(([, v]) => v !== undefined)),
          id,
          itemCode: e.itemCode,
          team: e.team ?? rule?.team ?? currentTeam,
          ruleId: e.ruleId,
          quantity: e.quantity ?? item?.min_order_qty ?? 1,
          source,
          ruleCode: e.ruleCode && e.ruleCode !== e.itemCode ? e.ruleCode : undefined,
          demandType,
          purchaseReason,
          priority: e.fields?.priority ?? purchaseReasonOf(purchaseReason)?.priority ?? reason?.priority,
          addedBy: currentUser.employeeId,
          addedAt: now,
        });
        added.push(id);
      }
      if (fresh.length) setCartState((prev) => [...prev, ...fresh]);
      return { added, skipped };
    },
    [cart, ruleById, demandReasons, leadTimeFor, currentUser.employeeId, currentProcess, currentTeam, setCartState],
  );

  /** Copy a line so the same code can be bought again (another process, EM No or plan). */
  const duplicateCartLine = useCallback(
    (id: string) => {
      setCartState((prev) => {
        const i = prev.findIndex((l) => l.id === id);
        if (i < 0) return prev;
        const copy: PurchasePrepItem = { ...prev[i], id: newId('line'), ruleId: undefined, source: 'MANUAL', addedAt: new Date().toISOString() };
        return [...prev.slice(0, i + 1), copy, ...prev.slice(i + 1)];
      });
    },
    [setCartState],
  );

  const updateCartLine = useCallback(
    (id: string, patch: Partial<PurchasePrepItem>) => {
      setCartState((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    },
    [setCartState],
  );

  const removeFromCart = useCallback(
    (ids: string[]) => {
      const drop = new Set(ids);
      setCartState((prev) => prev.filter((l) => !drop.has(l.id)));
    },
    [setCartState],
  );

  const submitCart = useCallback(
    (ids: string[]): SubmitResult => {
      const chosen = new Set(ids);
      const batchId = `BATCH-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const nowIso = new Date().toISOString();
      const created: string[] = [];
      const orderedRuleIds = new Set<string>();

      for (const line of cart) {
        if (!chosen.has(line.id)) continue;
        const item = lookupQCode(line.itemCode);
        if (!item) continue;
        const rule = line.ruleId ? ruleById.get(line.ruleId) : undefined;
        // Each line is bought or only priced; a quote line carries its own fields only.
        const quoteOnly = line.purpose === 'QUOTE_ONLY';
        const em = line.emNo ? emNoList.find((e) => e.emNo === line.emNo) : undefined;
        const reason = demandReasons.find((r) => r.code === line.demandType);
        const priority: Priority = line.priority ?? reason?.priority ?? 'MEDIUM';
        const customName = customNames[line.itemCode];
        const lines = linesOf(line);
        const noteParts = [
          `[Batch ${batchId}]`,
          `[Team: ${teamName(line.team)}]`,
          `[Source: ${line.source}]`,
          line.ruleCode ? `[Bought instead of ${line.ruleCode}]` : '',
          lines.length ? `[Lines: ${lines.join(', ')}]` : '',
          line.machineName ? `[Machine: ${line.machineName}]` : '',
          line.quantityFormula ? `[Formula: ${line.quantityFormula}]` : '',
        ].filter(Boolean);

        created.push(
          addRequisition({
            code: item.item_code,
            itemCode: item.item_code,
            title: customName || item.description,
            customName,
            category: item.catalog_group || 'Spare Parts',
            quantity: line.quantity,
            unit: item.uom || 'EA',
            estimatedPrice: line.quotedUnitPrice ?? item.unit_price_sp,
            currency: 'USD',
            status: 'SUBMITTED',
            purpose: 'PURCHASE',
            fromQuoteRequisitionId: line.fromQuoteRequisitionId,
            priority,
            urgencyLevel: priority,
            urgent: line.urgent || undefined,
            activeCode: item.interlock_stop_po ? { status: 'NEEDED' } : undefined,
            quote: needsQuote(item) ? { status: 'NEEDED' } : undefined,
            // LEC's quote mail lists what the purchaser quotes from.
            quoteSpec: needsQuote(item) ? quoteSpecFor(line.quoteSpec, em) : undefined,
            urgentReason: line.urgent ? line.urgentReason?.trim() : undefined,
            demandType: line.demandType,
            purchaseReason: line.purchaseReason,
            whyNew: line.whyNew,
            whyNewNote: line.whyNewNote?.trim() || undefined,
            referenceNo: line.referenceNo?.trim() || undefined,
            team: line.team,
            department: teamName(line.team),
            ruleId: line.ruleId,
            requestorEmployeeId: currentUser.employeeId,
            requestorName: currentUser.name,
            requestedBy: `${currentUser.employeeId} (${currentUser.name})`,
            processStep: line.processStep,
            machineName: line.machineName,
            machineLine: lines[0],
            machineLines: lines.length ? lines : undefined,
            ebomUnitCode: line.ebomUnit,
            ebomAssemblyCode: line.ebomAssembly,
            ebomEmNo: line.emNo,
            targetDeliveryDate: line.neededBy,
            problemDescription: line.problemDescription,
            currentSituation: line.currentSituation,
            lineRunningStatus: line.lineRunningStatus,
            bufferQuantityOnLine: line.bufferQuantityOnLine,
            quantityLogicText: line.quantityFormula,
            usageStart: line.usageStart,
            usageEnd: line.usageEnd,
            moq: item.min_order_qty,
            spq: line.spq,
            safetyStock: rule?.minStock,
            purchaseCycle: rule?.periodic ? `CUSTOM_${rule.periodic.intervalDays}_DAYS` : undefined,
            substituteType: line.substituteType,
            substituteCode: line.substituteCode ?? line.ruleCode,
            substituteReason: line.substituteReason,
            customNameReason: line.customNameReason,
            notes: `${noteParts.join(' ')} ${quoteOnly ? '' : line.problemDescription ?? ''}`.trim(),
            batchId,
            // Stop PO matters only for a PO, which a quote-only requisition never gets.
            ...(quoteOnly ? quoteOnlyFields(line, em) : {}),
          }),
        );
        if (rule?.periodic && !quoteOnly) orderedRuleIds.add(rule.id);
      }

      if (orderedRuleIds.size) {
        setRules((prev) =>
          prev.map((r) =>
            orderedRuleIds.has(r.id) && r.periodic ? { ...r, periodic: { ...r.periodic, lastOrderedAt: nowIso }, updatedAt: nowIso } : r,
          ),
        );
      }
      setCartState((prev) => prev.filter((l) => !chosen.has(l.id)));
      return { batchId, codes: created };
    },
    [cart, ruleById, demandReasons, customNames, addRequisition, currentUser, teamName, setRules, setCartState, emNoList],
  );

  const data = useMemo<ReplenishmentData>(() => ({
    itemsVersion, loadItems, replenishmentError, customNames, getDisplayName, leadTimeFor,
    leadTimes, teamName, rules, ruleById, rulesByCode, groups, groupByCode, suggestionContext,
    suggestions, actionableCount, cart, cartCodes, cartCountByCode, openReqsByCode,
    openRequisitionScopes,
  }), [
    itemsVersion, loadItems, replenishmentError, customNames, getDisplayName, leadTimeFor,
    leadTimes, teamName, rules, ruleById, rulesByCode, groups, groupByCode, suggestionContext,
    suggestions, actionableCount, cart, cartCodes, cartCountByCode, openReqsByCode,
    openRequisitionScopes,
  ]);

  const actions = useStableActions<ReplenishmentActions>({
    setCustomName, addCustomName, setLeadTimes, upsertRules, removeRules, setRulesPaused,
    replaceRulesAndGroups, saveGroup, saveGroups, removeGroup, snooze, skipCycle, addToCart,
    duplicateCartLine, updateCartLine, setCart: setCartState, removeFromCart, submitCart,
  });

  return (
    <ReplenishmentDataContext.Provider value={data}>
      <ReplenishmentActionsContext.Provider value={actions}>{children}</ReplenishmentActionsContext.Provider>
    </ReplenishmentDataContext.Provider>
  );
};

/** The data only: for components that must not re-render on every action call. */
export function useReplenishmentData(): ReplenishmentData {
  const data = useContext(ReplenishmentDataContext);
  if (!data) throw new Error('useReplenishmentData must be used inside ReplenishmentProvider');
  return data;
}

/** The actions only: the same object for the whole session, so it never re-renders the caller. */
export function useReplenishmentActions(): ReplenishmentActions {
  const actions = useContext(ReplenishmentActionsContext);
  if (!actions) throw new Error('useReplenishmentActions must be used inside ReplenishmentProvider');
  return actions;
}

/** The context, or undefined outside ReplenishmentProvider (components that also work alone). */
export function useOptionalReplenishment(): ReplenishmentContextType | undefined {
  const data = useContext(ReplenishmentDataContext);
  const actions = useContext(ReplenishmentActionsContext);
  return useMemo(() => (data && actions ? { ...data, ...actions } : undefined), [data, actions]);
}

/** Data and actions together, as the screens have always read them. */
export function useReplenishment(): ReplenishmentContextType {
  const ctx = useOptionalReplenishment();
  if (!ctx) throw new Error('useReplenishment must be used inside ReplenishmentProvider');
  return ctx;
}
