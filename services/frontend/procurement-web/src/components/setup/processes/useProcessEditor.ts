import { useMemo, useRef, useState } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import {
  EMPTY_DRAFT, applyProcessImport, changeCount, processLines, processProblems, toBatch, valuesOf,
  type ImportRow, type ProcessDraft, type ProcessLine, type ProcessValues,
} from './processDraft';

/** The save of the changes in one batch; a refusal marks the rows the server names. */
function useProcessSave(lines: readonly ProcessLine[], clear: () => void) {
  const { saveBatch } = useMasterData();
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [saveError, setSaveError] = useState<string | null>(null);
  const forget = () => {
    setErrors(new Map());
    setSaveError(null);
  };
  const save = async (): Promise<boolean> => {
    const { upserts, deletes } = toBatch(lines);
    const refused = await saveBatch('processes', upserts, deletes);
    if (!refused.length) {
      clear();
      forget();
      return true;
    }
    const byKey = new Map<string, string>();
    for (const e of refused) byKey.set(e.key, byKey.has(e.key) ? `${byKey.get(e.key)} · ${e.message}` : e.message);
    setErrors(byKey);
    setSaveError(refused.map((e) => e.message).join(' · '));
    return false;
  };
  return { save, errors, saveError, forget };
}

/** Settings › Processes: the catalog with the changes kept on screen, and the save of them in one batch. */
export function useProcessEditor() {
  const { t } = useLanguage();
  const { processes, usage, sync } = useMasterData();
  const [draft, setDraft] = useState<ProcessDraft>(EMPTY_DRAFT);
  const seq = useRef(0);
  const lines = useMemo(() => processLines(processes, draft), [processes, draft]);
  const problems = useMemo(() => processProblems(lines), [lines]);

  const usedBy = (code: string) => {
    const u = usage.process.get(code);
    return u && u.lines + u.teams + u.emNos > 0 ? t('setup.processes.usedBy', { lines: u.lines, teams: u.teams, emNos: u.emNos }) : '';
  };
  const update = (key: string, patch: Partial<ProcessValues> & { code?: string }) =>
    setDraft((d) => {
      const { code, ...values } = patch;
      const add = d.added.get(key);
      if (add) return { ...d, added: new Map(d.added).set(key, { code: code ?? add.code, values: { ...add.values, ...values } }) };
      const stored = processes.find((p) => p.code === key);
      if (!stored) return d;
      return { ...d, edits: new Map(d.edits).set(key, { ...(d.edits.get(key) ?? valuesOf(stored)), ...values }) };
    });
  const add = () => {
    seq.current += 1;
    const key = `new:${seq.current}`;
    setDraft((d) => ({ ...d, added: new Map([[key, { code: '', values: { name: '', active: true, note: '' } }], ...d.added]) }));
  };
  const remove = (key: string) =>
    setDraft((d) => {
      const rest = new Map(d.added);
      return rest.delete(key) ? { ...d, added: rest } : { ...d, deleted: new Set(d.deleted).add(key) };
    });
  const restore = (key: string) => setDraft((d) => ({ ...d, deleted: new Set([...d.deleted].filter((k) => k !== key)) }));
  const importRows = (rows: readonly ImportRow[]) => setDraft((d) => applyProcessImport(d, processes, rows));
  const discard = () => {
    setDraft(EMPTY_DRAFT);
    forget();
  };
  const { save, errors, saveError, forget } = useProcessSave(lines, () => setDraft(EMPTY_DRAFT));

  return {
    lines, problems, errors, saveError, usedBy, changes: changeCount(lines), total: processes.length,
    loading: sync.mode === 'loading', loadError: sync.mode === 'error' ? sync.error : null, saving: sync.saving,
    update, add, remove, restore, importRows, discard, save,
  };
}

export type ProcessEditor = ReturnType<typeof useProcessEditor>;
