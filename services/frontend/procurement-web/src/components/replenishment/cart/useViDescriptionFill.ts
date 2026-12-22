import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { isSsoDataMode } from '../../../data/dataMode';
import { lookupQCode } from '../../../data/nexacroItems';
import { assistantApi, assistantErrorKey } from '../../../services/assistantApi';
import type { QuoteSpec } from '../../../types/requisition';
import type { PurchasePrepItem } from '../../../types/replenishment';
import { earlierViDescription } from '../../../utils/quoteSpec';

/** Lines already filled once in this page: closing and opening a line does not ask again. */
const tried = new Set<string>();

/**
 * Fills a quote line's Vietnamese description once, when it is empty: from an earlier quote
 * request of the same code, else from the assistant (signed in only). `fill` asks again.
 */
export function useViDescriptionFill(line: PurchasePrepItem, onChange: (patch: Partial<PurchasePrepItem>) => void) {
  const { getToken } = useAuth();
  const { requisitions } = useProcurement();
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState('');
  const canAsk = isSsoDataMode();
  // The answer comes back later: it is merged into the line as it is then, not as it was asked.
  const latest = useRef({ line, onChange });
  latest.current = { line, onChange };
  const merge = useCallback((patch: QuoteSpec) => {
    const { line: now, onChange: change } = latest.current;
    change({ quoteSpec: { ...now.quoteSpec, ...patch } });
  }, []);

  const fill = useCallback(async () => {
    const token = getToken();
    const { line: now } = latest.current;
    const item = lookupQCode(now.itemCode);
    if (!token || !item) return;
    setBusy(true);
    setErrorKey('');
    try {
      const out = await assistantApi.quoteDescription(token, {
        item_code: now.itemCode,
        description: item.description,
        maker: item.maker,
        model: item.model,
        machine: now.machineName,
        process: now.processStep,
      });
      merge({ viDescription: out.text, viSource: out.found ? 'FOUND' : 'DRAFT', viLinks: out.links.length ? out.links : undefined });
    } catch (err) {
      setErrorKey(assistantErrorKey(err));
    } finally {
      setBusy(false);
    }
  }, [getToken, merge]);

  useEffect(() => {
    if (tried.has(line.id) || line.quoteSpec?.viDescription?.trim()) return;
    tried.add(line.id);
    const earlier = earlierViDescription(requisitions, line.itemCode);
    if (earlier) merge(earlier);
    else if (canAsk) void fill();
    // `tried` keeps it to once per line: an edit reruns the effect but asks nothing.
  }, [line.id, line.itemCode, line.quoteSpec?.viDescription, requisitions, canAsk, fill, merge]);

  return { busy, errorKey, canAsk, fill };
}
