import { useCallback, useEffect, useRef, useState } from 'react';
import { readPersisted, usePersistentState } from './usePersistentState';
import { offlineReplenishment } from '../data/offlineReplenishment';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../services/procurementApi';
import { DocSync, NoteSync, replenishmentApi, type DocKind } from '../services/replenishmentApi';
import type { PurchasePrepItem, ReplenishmentRule, SubstituteGroup } from '../types/replenishment';

type LegacyRule = Omit<ReplenishmentRule, 'id' | 'team'> & Partial<Pick<ReplenishmentRule, 'id' | 'team'>>;
type LegacyLine = Omit<PurchasePrepItem, 'id' | 'team'> & Partial<Pick<PurchasePrepItem, 'id' | 'team'>>;

/** v1 stored one rule / cart line per code without id or team; give them both. */
function migrateRules(fallbackTeam: string): ReplenishmentRule[] {
  const old = readPersisted<LegacyRule[] | null>('ops_procurement_replenishment_rules_v1', () => null);
  // First run: none (signed in they come from procurement-api).
  if (!old) return offlineReplenishment().rules;
  return old.map((r) => ({ ...r, id: r.id ?? `rule-${r.itemCode}`, team: r.team ?? fallbackTeam }));
}
function migrateCart(fallbackTeam: string): PurchasePrepItem[] {
  const old = readPersisted<LegacyLine[] | null>('ops_procurement_purchase_prep_v1', () => null);
  if (!old) return [];
  return old.map((l, i) => ({ ...l, id: l.id ?? `line-${l.itemCode}-${i}`, team: l.team ?? fallbackTeam }));
}

/**
 * Rules, groups, the cart, custom names, lead times and snoozes, kept in the browser; signed in,
 * all but the snoozes are kept by procurement-api: read once, then every change is saved
 * (services/replenishmentApi.ts).
 */
export function useReplenishmentStore(currentTeam: string) {
  // Same key the Q-Code view already used, so existing custom names are kept.
  const [customNames, setCustomNames] = usePersistentState<Record<string, string>>('ops_procurement_item_custom_names', () => offlineReplenishment().customNames);
  const [leadTimes, setLeadTimesState] = usePersistentState<Record<string, number>>('ops_procurement_lead_times_v1', () => offlineReplenishment().leadTimes);
  const [rules, setRules] = usePersistentState<ReplenishmentRule[]>('ops_procurement_replenishment_rules_v2', () =>
    migrateRules(currentTeam),
  );
  const [groups, setGroups] = usePersistentState<SubstituteGroup[]>('ops_procurement_substitute_groups_v1', () => offlineReplenishment().groups);
  const [cart, setCartState] = usePersistentState<PurchasePrepItem[]>('ops_procurement_purchase_prep_v2', () => migrateCart(currentTeam));
  // Snoozes are per rule now; v1 snoozes were per code and are dropped.
  const [snoozedUntil, setSnoozedUntil] = usePersistentState<Record<string, string>>('ops_procurement_replenishment_snooze_v2', {});

  const { session, getToken } = useAuth();
  const [replenishmentError, setReplenishmentError] = useState<string | null>(null);
  const [onServer, setOnServer] = useState(false);
  const loadedRef = useRef(false);
  const reloadRef = useRef<() => Promise<void>>(async () => {});
  const syncRef = useRef<{
    rules: DocSync<ReplenishmentRule>; groups: DocSync<SubstituteGroup>; cart: DocSync<PurchasePrepItem>; notes: NoteSync;
  } | null>(null);
  if (!syncRef.current) {
    const token = () => {
      const t = getToken();
      if (!t) throw new ApiError(401, 'SESSION_INVALID', 'Not signed in to procurement-api.');
      return t;
    };
    const failed = (what: string) => (_key: string, err: unknown) => {
      const text = `${what} not saved: ${err instanceof ApiError ? err.detail : String(err)}`;
      void reloadRef.current().then(() => setReplenishmentError(text));
    };
    const docs = <T extends { id: string }>(kind: DocKind, what: string) => new DocSync<T>({
      save: (id, version, doc) => replenishmentApi.save<T>(token(), kind, id, version, doc),
      remove: (id, version) => replenishmentApi.remove(token(), kind, id, version),
    }, failed(what));
    syncRef.current = {
      rules: docs<ReplenishmentRule>('rules', 'Replenishment rule'),
      groups: docs<SubstituteGroup>('substitute-groups', 'Substitute group'),
      cart: docs<PurchasePrepItem>('prep-lines', 'Purchase prep line'),
      notes: new NoteSync({ save: (code, note) => replenishmentApi.saveNote(token(), code, note) }, failed('Custom name or lead time')),
    };
  }
  const reload = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const [r, g, c, n] = await Promise.all([
        replenishmentApi.list<ReplenishmentRule>(token, 'rules'),
        replenishmentApi.list<SubstituteGroup>(token, 'substitute-groups'),
        replenishmentApi.list<PurchasePrepItem>(token, 'prep-lines'),
        replenishmentApi.notes(token),
      ]);
      const sync = syncRef.current!;
      sync.rules.reset(r.items);
      sync.groups.reset(g.items);
      sync.cart.reset(c.items);
      sync.notes.reset(n);
      setRules(r.items.map((i) => i.document));
      setGroups(g.items.map((i) => i.document));
      setCartState(c.items.map((i) => i.document));
      setCustomNames(n.custom_names);
      setLeadTimesState(n.lead_times);
      loadedRef.current = true;
      setOnServer(true);
      setReplenishmentError(null);
    } catch (err) {
      // Never read from the server: the browser's earlier copy may show rows deleted since. After a
      // first read, the rows on screen are the server's and stay through a failed reload.
      if (!loadedRef.current) {
        setRules([]);
        setGroups([]);
        setCartState([]);
        setCustomNames({});
        setLeadTimesState({});
      }
      setReplenishmentError(err instanceof ApiError ? err.detail : String(err));
    }
  }, [getToken, setRules, setGroups, setCartState, setCustomNames, setLeadTimesState]);
  reloadRef.current = reload;
  const signedInAs = session?.user.employee_number ?? null;
  useEffect(() => {
    if (signedInAs) void reload();
  }, [signedInAs, reload]);
  useEffect(() => { if (onServer) syncRef.current!.rules.push(rules); }, [onServer, rules]);
  useEffect(() => { if (onServer) syncRef.current!.groups.push(groups); }, [onServer, groups]);
  useEffect(() => { if (onServer) syncRef.current!.cart.push(cart); }, [onServer, cart]);
  useEffect(() => { if (onServer) syncRef.current!.notes.push(customNames, leadTimes); }, [onServer, customNames, leadTimes]);

  return {
    customNames, setCustomNames, leadTimes, setLeadTimesState, rules, setRules, groups, setGroups,
    cart, setCartState, snoozedUntil, setSnoozedUntil, replenishmentError, setReplenishmentError,
    signedInAs, getToken,
  };
}
