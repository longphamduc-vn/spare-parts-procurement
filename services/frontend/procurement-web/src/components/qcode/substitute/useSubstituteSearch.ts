import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { assistantApi, assistantErrorKey, type SubstituteAnswer } from '../../../services/assistantApi';
import { candidateKey, needsRegistering, type SubstituteExportRow, type SubstitutePart } from './substituteExcel';

/** The most codes one AI search takes: each one is a slow web search plus EMS searches. */
export const MAX_SUBSTITUTE_CODES = 5;

export type CardStatus = 'waiting' | 'busy' | 'done' | 'error';

export interface SubstituteCard {
  part: SubstitutePart;
  status: CardStatus;
  answer?: SubstituteAnswer;
  errorKey?: string;
  /** When the current ask started (ms), for the seconds shown while it runs. */
  startedAt?: number;
  /** How long the last ask took. */
  seconds?: number;
}

const pickable = (answer: SubstituteAnswer) =>
  answer.candidates.filter(needsRegistering).map((c) => candidateKey(answer.item_code, c.model));

/** The picked models without a code, with the part and answer each came from. */
function exportRowsOf(cards: readonly SubstituteCard[], picked: ReadonlySet<string>): SubstituteExportRow[] {
  return cards.flatMap(({ part, answer }) =>
    answer
      ? answer.candidates
          .filter((c) => needsRegistering(c) && picked.has(candidateKey(part.item_code, c.model)))
          .map((candidate) => ({ part, answer, candidate }))
      : [],
  );
}

/**
 * Asks the assistant for each part in turn (one at a time, so each card fills as its answer
 * comes), and keeps which models without a code are picked for the Excel. Closing stops it.
 */
export function useSubstituteSearch(parts: readonly SubstitutePart[]) {
  const { getToken } = useAuth();
  const [cards, setCards] = useState<SubstituteCard[]>(() => parts.map((part) => ({ part, status: 'waiting' })));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const abort = useRef<AbortController | null>(null);

  const patch = (code: string, next: Partial<SubstituteCard>) =>
    setCards((prev) => prev.map((c) => (c.part.item_code === code ? { ...c, ...next } : c)));

  const ask = useCallback(
    async (part: SubstitutePart, signal: AbortSignal) => {
      const token = getToken();
      if (!token) return;
      const startedAt = Date.now();
      const took = () => Math.round((Date.now() - startedAt) / 1000);
      patch(part.item_code, { status: 'busy', errorKey: undefined, startedAt });
      try {
        const answer = await assistantApi.substituteModels(token, part, signal);
        patch(part.item_code, { status: 'done', answer, seconds: took() });
        setPicked((prev) => new Set([...prev, ...pickable(answer)]));
      } catch (err) {
        if (!signal.aborted) patch(part.item_code, { status: 'error', errorKey: assistantErrorKey(err), seconds: took() });
      }
    },
    [getToken],
  );

  useEffect(() => {
    const controller = new AbortController();
    abort.current = controller;
    void (async () => {
      for (const part of parts) {
        if (controller.signal.aborted) return;
        await ask(part, controller.signal);
      }
    })();
    return () => controller.abort();
    // The parts are fixed for the panel's life: it is mounted again for a new selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per opened panel
  }, []);

  const retry = (part: SubstitutePart) => {
    const signal = abort.current?.signal;
    if (signal && !signal.aborted) void ask(part, signal);
  };

  const toggle = (key: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return { cards, picked, toggle, retry, exportRows: exportRowsOf(cards, picked) };
}
