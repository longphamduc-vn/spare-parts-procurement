import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { saveProblems } from '../../services/ebomApi';
import { EBOM_REASONS, type EbomProblem, type EbomReason, type RowChoice, type SaveMeta, type SaveResult } from '../../types/ebom';
import { buttonClass, inputClass, labelClass } from '../common/Drawer';
import { MUTED, ModalFrame } from './ebomUi';
import { ProblemList, errorText } from './ProblemList';

/** Sends one save: first with `dry_run` (effects and warnings), then for real. */
export type SaveRun = (meta: SaveMeta, choices: RowChoice[]) => Promise<SaveResult>;
type Action = RowChoice['action'];

const CHOICE_NEEDED = 'ROW_CHOICE_NEEDED';

interface Check {
  result: SaveResult | null;
  problems: EbomProblem[];
  error: string;
  busy: boolean;
}

/** The dry run and the save, with the choice per row of a code that leaves its substitute group. */
function useSaveRun(run: SaveRun) {
  const { t } = useLanguage();
  const [check, setCheck] = useState<Check>({ result: null, problems: [], error: '', busy: true });
  const [choices, setChoices] = useState<ReadonlyMap<string, Action>>(new Map());
  const [asked, setAsked] = useState<string[]>([]);
  const send = async (meta: SaveMeta): Promise<SaveResult | null> => {
    setCheck((c) => ({ ...c, busy: true, error: '' }));
    const list = [...choices].map(([key, action]) => {
      const [process_code, target_code, item] = key.split('|');
      return { process_code, target_code, item, action };
    });
    try {
      const result = await run(meta, list);
      setCheck({ result, problems: [], error: '', busy: false });
      return result;
    } catch (err) {
      const problems = saveProblems(err);
      const more = problems.filter((p) => p.code === CHOICE_NEEDED).map((p) => p.key);
      if (more.length) setAsked((a) => [...a, ...more.filter((k) => !a.includes(k))]);
      setCheck({ result: null, problems, error: problems.length ? '' : errorText(t, err), busy: false });
      return null;
    }
  };
  return { check, choices, setChoices, asked, send };
}

/** For each row of a code leaving its substitute group: move it to the primary code, or keep the code. */
const RowChoices: React.FC<{ keys: readonly string[]; choices: ReadonlyMap<string, Action>; onChange: (next: ReadonlyMap<string, Action>) => void }> = ({ keys, choices, onChange }) => {
  const { t } = useLanguage();
  if (!keys.length) return null;
  const setAll = (action: Action) => onChange(new Map(keys.map((k) => [k, action])));
  const set = (key: string, action: Action) => onChange(new Map(choices).set(key, action));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <span className="font-bold flex-1">{t('ebom.save.choicesTitle', { n: keys.length })}</span>
        <button type="button" onClick={() => setAll('MOVE_TO_PRIMARY')} className="font-semibold text-blue-600 hover:underline">{t('ebom.save.allMove')}</button>
        <button type="button" onClick={() => setAll('KEEP')} className="font-semibold text-blue-600 hover:underline">{t('ebom.save.allKeep')}</button>
      </div>
      {keys.map((key) => (
        <div key={key} className="flex items-center gap-2">
          <span className="flex-1 font-mono truncate" title={key}>{key.replace(/\|/g, ' · ')}</span>
          <select value={choices.get(key) ?? ''} onChange={(e) => set(key, e.target.value as Action)} aria-label={t('ebom.save.choiceFor', { key })} className={`${inputClass} !w-44 !py-1`}>
            <option value="" disabled>{t('ebom.save.choose')}</option>
            <option value="MOVE_TO_PRIMARY">{t('ebom.save.move')}</option>
            <option value="KEEP">{t('ebom.save.keep')}</option>
          </select>
        </div>
      ))}
    </div>
  );
};

/** What the save changes: rows, targets, lines and processes touched. */
const Effects: React.FC<{ result: SaveResult }> = ({ result }) => {
  const { t } = useLanguage();
  if (!result.changes) return <p className={MUTED}>{t('ebom.save.nothing')}</p>;
  const { targets, lines, processes } = result.effects;
  return (
    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 space-y-0.5 text-slate-700 dark:text-slate-200">
      <div className="font-bold">{t('ebom.save.changes', { n: result.changes })}</div>
      {targets > 0 && <div>{t('ebom.save.targets', { n: targets })}</div>}
      {lines.length > 0 && <div>{t('ebom.save.lines', { list: lines.join(', ') })}</div>}
      {processes.length > 0 && <div>{t('ebom.save.processes', { list: processes.join(', ') })}</div>}
    </div>
  );
};

/** Reason and note of the save; an undo has its reason fixed. */
const ReasonFields: React.FC<{ reason: EbomReason | ''; fixed: boolean; note: string; onReason: (r: EbomReason) => void; onNote: (n: string) => void }> = ({ reason, fixed, note, onReason, onNote }) => {
  const { t } = useLanguage();
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label>
        <span className={labelClass}>{t('ebom.save.reason')}</span>
        <select value={reason} disabled={fixed} onChange={(e) => onReason(e.target.value as EbomReason)} className={inputClass}>
          <option value="" disabled>{t('ebom.save.chooseReason')}</option>
          {EBOM_REASONS.map((r) => <option key={r} value={r}>{t(`ebom.reason.${r}`)}</option>)}
        </select>
      </label>
      <label>
        <span className={labelClass}>{t('ebom.save.note')}</span>
        <input value={note} maxLength={1000} onChange={(e) => onNote(e.target.value)} placeholder={t('ebom.save.notePlaceholder')} className={inputClass} />
      </label>
    </div>
  );
};

export interface SaveDialogProps {
  title: string;
  run: SaveRun;
  /** An undo is always a CORRECTION. */
  fixedReason?: EbomReason;
  /** What the user is about to save, in words, above the reason. */
  summary?: React.ReactNode;
  onDone: (result: SaveResult) => void;
  onClose: () => void;
}

/**
 * One save of the EBOM: the dry run shows the effects, warnings and problems first; Save sends the
 * same changes with the reason and note. One problem and nothing is saved.
 */
export const SaveDialog: React.FC<SaveDialogProps> = ({ title, run, fixedReason, summary, onDone, onClose }) => {
  const { t } = useLanguage();
  const [reason, setReason] = useState<EbomReason | ''>(fixedReason ?? '');
  const [note, setNote] = useState('');
  const { check, choices, setChoices, asked, send } = useSaveRun(run);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- checked once, then again when a row choice changes
  useEffect(() => void send({ reason: reason || 'CORRECTION', note, dry_run: true }), [choices]);
  const save = async () => {
    const result = reason ? await send({ reason, note: note.trim(), dry_run: false }) : null;
    if (result) onDone(result);
  };
  const ready = !!reason && !check.busy && !!check.result?.changes;
  const footer = (
    <>
      <button type="button" onClick={onClose} className={buttonClass.secondary}>{t('common.cancel')}</button>
      <button type="button" onClick={() => void save()} disabled={!ready} title={reason ? undefined : t('ebom.save.chooseReason')} className={buttonClass.primary}>
        {check.busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {t('ebom.save.confirm')}
      </button>
    </>
  );
  return (
    <ModalFrame title={title} label={title} onClose={onClose} footer={footer} wide={asked.length > 0}>
      {summary}
      <ReasonFields reason={reason} fixed={!!fixedReason} note={note} onReason={setReason} onNote={setNote} />
      {check.busy && !check.result && <p className={MUTED}>{t('ebom.save.checking')}</p>}
      {check.result && <Effects result={check.result} />}
      <ProblemList items={check.result?.warnings ?? []} tone="warning" title={t('ebom.save.warnings')} />
      <RowChoices keys={asked} choices={choices} onChange={setChoices} />
      <ProblemList items={check.problems.filter((p) => p.code !== CHOICE_NEEDED || !choices.has(p.key))} tone="danger" title={t('ebom.save.problems')} />
      {check.error && <p role="alert" className="text-rose-600 dark:text-rose-400">{check.error}</p>}
    </ModalFrame>
  );
};
