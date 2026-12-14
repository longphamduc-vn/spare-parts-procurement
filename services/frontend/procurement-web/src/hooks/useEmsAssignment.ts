import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { itemsApi } from '../services/itemsApi';
import type { ItemBuyer } from '../utils/sourcing';

/** Answers kept for 10 minutes, shared by every screen (item-popup is one EMS call per code). */
const TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; buyer: ItemBuyer | null }>();
const asking = new Set<string>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

export interface EmsAssignment {
  /** Code → buyer EMS shows (null: EMS has none). Codes not asked yet are missing. */
  buyers: Map<string, ItemBuyer | null>;
  loading: boolean;
  error: string;
}

/** Reads from EMS who buys each code (POST /items/buyers), 50 codes per call, once per code. */
export function useEmsAssignment(codes: readonly string[]): EmsAssignment {
  const { session, getToken } = useAuth();
  const [tick, setTick] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const key = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))].sort().join(',');

  useEffect(() => {
    const f = () => setTick((t) => t + 1);
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  }, []);

  useEffect(() => {
    const token = session ? getToken() : null;
    if (!token || !key) return;
    const now = Date.now();
    const todo = key.split(',').filter((c) => !asking.has(c) && !((cache.get(c)?.at ?? 0) > now - TTL_MS));
    if (!todo.length) return;
    let alive = true;
    todo.forEach((c) => asking.add(c));
    setLoading(true);
    (async () => {
      try {
        for (let i = 0; i < todo.length; i += 50) {
          const part = todo.slice(i, i + 50);
          const got = new Map((await itemsApi.buyers(token, part)).map((b) => [b.item, b]));
          for (const c of part) cache.set(c, { at: Date.now(), buyer: got.get(c) ?? null });
          changed();
        }
        if (alive) setError('');
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      } finally {
        todo.forEach((c) => asking.delete(c));
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [key, session, getToken]);

  const buyers = new Map<string, ItemBuyer | null>();
  void tick;
  for (const c of key ? key.split(',') : []) {
    const hit = cache.get(c);
    if (hit) buyers.set(c, hit.buyer);
  }
  return { buyers, loading, error };
}
