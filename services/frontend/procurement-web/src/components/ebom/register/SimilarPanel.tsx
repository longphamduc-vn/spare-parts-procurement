import React, { useState } from 'react';
import { Copy, Plus } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { EbomProcess, EbomTarget } from '../../../types/ebom';
import { buttonClass } from '../../common/Drawer';
import { MUTED } from '../ebomUi';
import { addRows, putRow, rowKey, toggleDelete, type RegisterDraft, type ShownRow } from './registerDraft';
import { similarOf, suggestionsFor } from './registerModel';
import type { RegisterState } from './useRegister';

const SECTION = 'space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800';

/** ② Codes the similar targets have and this one lacks; ticked ones are added with their usual quantity. */
const Suggestions: React.FC<{ target: EbomTarget; state: RegisterState; similar: readonly EbomTarget[]; canEdit: boolean }> = ({ target, state, similar, canEdit }) => {
  const { t } = useLanguage();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const list = suggestionsFor(state.rows, state.infos, target.code, similar);
  const data = state.data;
  if (!list.length || !data) return null;
  const add = () => {
    let next = state.draft;
    for (const s of list.filter((x) => picked.has(x.item))) next = addRows(next, data, { targets: [target.code], items: [s.item], qty: s.qty, infos: state.infos }).draft;
    state.setDraft(next);
    setPicked(new Set());
  };
  const toggle = (item: string) => setPicked((p) => (p.has(item) ? new Set([...p].filter((x) => x !== item)) : new Set([...p, item])));
  return (
    <section className={SECTION}>
      <div className="flex items-center gap-2">
        <h4 className="font-bold flex-1">{t('ebom.similar.suggestTitle', { n: similar.length })}</h4>
        {canEdit && <button type="button" onClick={add} disabled={!picked.size} className={buttonClass.secondary}><Plus className="w-3.5 h-3.5" /> {t('ebom.similar.addPicked', { n: picked.size })}</button>}
      </div>
      {list.map((s) => (
        <label key={s.item} className="flex items-center gap-2">
          {canEdit && <input type="checkbox" checked={picked.has(s.item)} onChange={() => toggle(s.item)} />}
          <span className="font-mono font-bold w-24">{s.item}</span>
          <span className={`flex-1 truncate ${MUTED}`}>{state.infos.get(s.item)?.desc || '—'}</span>
          <span className="tabular-nums">{t('ebom.similar.held', { n: s.holders, total: similar.length, qty: s.qty })}</span>
        </label>
      ))}
    </section>
  );
};

/** Copies the unsaved changes of `target` to other targets: another quantity is kept unless overwritten. */
export function applyToTargets(draft: RegisterDraft, data: EbomProcess, opts: { changed: readonly ShownRow[]; rows: readonly ShownRow[]; targets: readonly string[]; overwrite: boolean }): RegisterDraft {
  const held = new Map(opts.rows.filter((r) => r.state !== 'deleted').map((r) => [rowKey(r.target_code, r.item), r]));
  let next = draft;
  for (const target of opts.targets) {
    for (const c of opts.changed) {
      const there = held.get(rowKey(target, c.item));
      if (c.state === 'deleted') {
        if (there) next = toggleDelete(next, data, target, c.item);
      } else if (!there || (opts.overwrite && there.qty !== c.qty)) {
        next = putRow(next, data, { target_code: target, item: c.item, qty: c.qty, note: there?.note ?? '' });
      }
    }
  }
  return next;
}

/** ③ The changes just made here, applied to the ticked similar targets. */
const ApplyToSimilar: React.FC<{ target: EbomTarget; state: RegisterState; similar: readonly EbomTarget[] }> = ({ target, state, similar }) => {
  const { t } = useLanguage();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [overwrite, setOverwrite] = useState(false);
  const changed = state.rows.filter((r) => r.target_code === target.code && r.state !== 'stored');
  const data = state.data;
  if (!changed.length || !similar.length || !data) return null;
  const toggle = (code: string) => setPicked((p) => (p.has(code) ? new Set([...p].filter((x) => x !== code)) : new Set([...p, code])));
  const other = changed.filter((c) => c.state !== 'deleted').reduce((n, c) => n + state.rows.filter((r) => picked.has(r.target_code) && r.item === c.item && r.qty !== c.qty && r.state !== 'deleted').length, 0);
  const apply = () => (state.setDraft(applyToTargets(state.draft, data, { changed, rows: state.rows, targets: [...picked], overwrite })), setPicked(new Set()));
  return (
    <section className={SECTION}>
      <div className="flex items-center gap-2">
        <h4 className="font-bold flex-1">{t('ebom.similar.applyTitle', { n: changed.length })}</h4>
        <button type="button" onClick={() => setPicked(picked.size === similar.length ? new Set() : new Set(similar.map((s) => s.code)))} className="font-semibold text-blue-600 hover:underline">{t('ebom.similar.all')}</button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-1">
        {similar.map((s) => (
          <label key={s.code} className="flex items-center gap-1.5" title={s.code}><input type="checkbox" checked={picked.has(s.code)} onChange={() => toggle(s.code)} /><span className="truncate">{s.machine}</span><span className={`font-mono ${MUTED}`}>{s.line_id}</span></label>
        ))}
      </div>
      {other > 0 && <label className="flex items-center gap-1.5"><input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />{t('ebom.similar.overwrite', { n: other })}</label>}
      <button type="button" onClick={apply} disabled={!picked.size} className={buttonClass.secondary}><Copy className="w-3.5 h-3.5" /> {t('ebom.similar.apply', { n: picked.size })}</button>
    </section>
  );
};

/** Suggestions from, and copying to, the similar targets (same names on other lines and machines). */
export const SimilarPanel: React.FC<{ target: EbomTarget; state: RegisterState; canEdit: boolean }> = ({ target, state, canEdit }) => {
  const similar = similarOf(state.data?.targets ?? [], target);
  if (!similar.length) return null;
  return (
    <>
      <Suggestions target={target} state={state} similar={similar} canEdit={canEdit} />
      {canEdit && <ApplyToSimilar target={target} state={state} similar={similar} />}
    </>
  );
};
