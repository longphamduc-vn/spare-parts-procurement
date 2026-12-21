import React, { useState } from 'react';
import { History } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { EbomItemInfo, EbomTarget } from '../../../types/ebom';
import { buttonClass, inputClass } from '../../common/Drawer';
import { Panel } from '../../common/Panel';
import { useToast } from '../../common/Toast';
import { CHIP, MUTED } from '../ebomUi';
import { AddCodes } from './AddCodes';
import { addRows } from './registerDraft';
import { pathOf } from './registerModel';
import { ReqTypesPanel, type ProcessSaveRequest, type ReqLists } from './ReqTypes';
import { RowsTable } from './RowsTable';
import { SimilarPanel } from './SimilarPanel';
import type { RegisterState } from './useRegister';

export interface TargetPanelProps {
  target: EbomTarget;
  state: RegisterState;
  canEdit: boolean;
  lists: ReqLists;
  onSave: (r: ProcessSaveRequest) => void;
  onHistory: (target: string) => void;
}

/** Path, line and the models planned on it: rows of codes limited to other models do not count. */
const Header: React.FC<{ target: EbomTarget; planned: readonly string[]; onHistory: () => void }> = ({ target, planned, onHistory }) => {
  const { t } = useLanguage();
  return (
    <div className="flex items-start gap-3">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-bold text-sm truncate" title={pathOf(target)}>{pathOf(target)}</span>
          <span className={CHIP}>{t(`ebom.level.${target.level}`)}</span>
        </div>
        <div className={`font-mono ${MUTED}`}>{target.code}</div>
        <div className={MUTED}>{t('ebom.target.line', { line: target.line_id || '—', models: planned.join(', ') || t('ebom.target.noPlan') })}</div>
      </div>
      <button type="button" onClick={onHistory} className={buttonClass.secondary}><History className="w-3.5 h-3.5" /> {t('ebom.history.open')}</button>
    </div>
  );
};

/** ① + Take from the codes of the process that are not on this target. */
const FromProcessCodes: React.FC<{ target: EbomTarget; state: RegisterState }> = ({ target, state }) => {
  const { t } = useLanguage();
  const [item, setItem] = useState('');
  const data = state.data;
  if (!data) return null;
  const here = new Set(state.rows.filter((r) => r.target_code === target.code).map((r) => r.item));
  const choices = [...data.codes.map((c) => c.item), ...state.draft.codes.keys()].filter((c) => !here.has(c));
  if (!choices.length) return null;
  const take = (code: string) => (setItem(''), state.setDraft(addRows(state.draft, data, { targets: [target.code], items: [code], qty: 1, infos: state.infos }).draft));
  return (
    <select value={item} onChange={(e) => take(e.target.value)} aria-label={t('ebom.rows.fromProcess')} className={`${inputClass} !w-64`}>
      <option value="">{t('ebom.rows.fromProcess')}</option>
      {choices.map((c) => <option key={c} value={c}>{c} · {state.infos.get(c)?.desc ?? ''}</option>)}
    </select>
  );
};

/** Right of Register (By target): the target's codes, suggestions from and copies to similar targets, required types. */
export const TargetPanel: React.FC<TargetPanelProps> = ({ target, state, canEdit, lists, onSave, onHistory }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const data = state.data;
  if (!data) return null;
  const add = (items: EbomItemInfo[], qty: number) => {
    state.learn(items);
    const infos = new Map([...state.infos, ...items.map((i) => [i.item, i] as const)]);
    const { draft, merged } = addRows(state.draft, data, { targets: [target.code], items: items.map((i) => i.item), qty, infos });
    state.setDraft(draft);
    if (merged.length) notify(t('ebom.rows.merged', { list: merged.map((m) => m.item).join(', ') }), { tone: 'warning' });
  };
  return (
    <Panel className="p-4 space-y-3">
      <Header target={target} planned={data.planned[target.line_id] ?? []} onHistory={() => onHistory(target.code)} />
      <RowsTable target={target} state={state} canEdit={canEdit} groupName={(id) => lists.partGroups.find((g) => g.id === id)?.name ?? ''} />
      {canEdit && (
        <div className="space-y-2">
          <AddCodes withQty label={t('ebom.rows.add')} onAdd={add} />
          <FromProcessCodes target={target} state={state} />
        </div>
      )}
      <SimilarPanel target={target} state={state} canEdit={canEdit} />
      <ReqTypesPanel data={data} target={target} lists={lists} canEdit={canEdit} onSave={onSave} />
    </Panel>
  );
};
