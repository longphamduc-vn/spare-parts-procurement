import { useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../common/Toast';
import { emsPoApi } from '../../services/emsPoApi';
import { ApiError } from '../../services/procurementApi';
import { parseDelimited } from '../../utils/csv';
import { correctionsOf, parseImport } from './poExcel';
import { SIGNED_OUT, poErrorText } from './poErrors';

/** procurement-api takes at most this many corrections in one import (ems_po_edit.MAX_BATCH). */
export const MAX_CORRECTIONS = 5000;

/** A row the server refused, by sheet row. */
export interface ServerProblem {
  line: number;
  woNo: string;
  message: string;
}

/** The server's refused rows (CORRECTIONS_INVALID), placed back on the sheet rows they came from. */
function serverProblems(err: unknown, lines: number[]): ServerProblem[] {
  if (!(err instanceof ApiError) || !Array.isArray(err.body.errors)) return [];
  return (err.body.errors as { row: number; wo_no: string; message: string }[]).map((e) => ({
    line: lines[e.row - 1] ?? 0,
    woNo: e.wo_no,
    message: e.message,
  }));
}

/** Paste or file → checked rows → one all-or-none import of the corrections. */
export function usePoImport(onDone: () => void) {
  const { t } = useLanguage();
  const { getToken } = useAuth();
  const notify = useToast();
  const [text, setTextState] = useState('');
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<ServerProblem[]>([]);

  const parsed = useMemo(() => parseImport(text.trim() ? parseDelimited(text) : []), [text]);
  const send = useMemo(() => correctionsOf(parsed.rows), [parsed]);
  const localProblems = parsed.rows.filter((r) => r.problem).length;
  const tooMany = send.items.length > MAX_CORRECTIONS;

  const setText = (next: string) => {
    setTextState(next);
    setError(null);
    setRefused([]);
  };

  const apply = async () => {
    const token = getToken();
    if (!token) return setError(poErrorText(t, SIGNED_OUT));
    setApplying(true);
    setError(null);
    setRefused([]);
    try {
      const res = await emsPoApi.importCorrections(token, send.items);
      notify(t('poTracking.import.done', '{{set}} correction(s) saved, {{cleared}} given back to EMS, {{unchanged}} unchanged.', { ...res }));
      onDone();
    } catch (err) {
      setRefused(serverProblems(err, send.lines));
      setError(poErrorText(t, err));
    } finally {
      setApplying(false);
    }
  };

  return {
    text,
    setText,
    parsed,
    corrections: send.items.length,
    localProblems,
    tooMany,
    refused,
    error,
    applying,
    canApply: parsed.headerOk && send.items.length > 0 && localProblems === 0 && !tooMany && !applying,
    apply,
  };
}

export type PoImport = ReturnType<typeof usePoImport>;
