import React, { useState } from 'react';
import { CheckCircle2, CircleAlert, Settings2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { EbomCategory, EbomProcess, EbomReqType, EbomTarget, PartGroup, ProcessChanges } from '../../../types/ebom';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import { ProcessPicker } from '../../setup/ProcessPicker';
import { MUTED } from '../ebomUi';
import { labelOf, labelOfCode, machineOf, reqTypesAround } from './registerModel';

/** A process save asked for by the Register tab; `fromDraft` clears the draft once saved. */
export interface ProcessSaveRequest {
  title: string;
  changes: Partial<ProcessChanges>;
  summary?: React.ReactNode;
  fromDraft?: boolean;
}

export interface ReqLists {
  categories: readonly EbomCategory[];
  partGroups: readonly PartGroup[];
}

interface Form {
  id: number | null;
  name: string;
  note: string;
  categories: string[];
  partGroups: string[];
  targets: string[];
  updated_at: string | null;
}

const formOf = (type: EbomReqType | undefined, target: string): Form =>
  type
    ? { id: type.id, name: type.name, note: type.note, categories: type.categories, partGroups: type.part_groups.map(String), targets: type.targets.map((x) => x.target_code), updated_at: type.updated_at }
    : { id: null, name: '', note: '', categories: [], partGroups: [], targets: [machineOf(target)], updated_at: null };

/** The fields of one required type: a name, its categories and/or part groups, where it is attached. */
const ReqForm: React.FC<{ form: Form; onForm: (f: Form) => void; lists: ReqLists; targets: readonly EbomTarget[] }> = ({ form, onForm, lists, targets }) => {
  const { t } = useLanguage();
  const catName = new Map(lists.categories.map((c) => [c.catalog_group_id, c.name]));
  const groupName = new Map(lists.partGroups.map((g) => [String(g.id), g.name]));
  const targetName = new Map(targets.map((x) => [x.code, labelOf(x)]));
  return (
    <div className="space-y-3">
      <label className="block"><span className={labelClass}>{t('ebom.req.name')}</span><input value={form.name} maxLength={100} onChange={(e) => onForm({ ...form, name: e.target.value })} className={inputClass} /></label>
      <div><span className={labelClass}>{t('ebom.req.categories')}</span><ProcessPicker value={form.categories} choices={lists.categories.map((c) => c.catalog_group_id)} onChange={(categories) => onForm({ ...form, categories })} label={t('ebom.req.categories')} nameOf={(c) => catName.get(c) ?? c} noneText={t('ebom.req.none')} /></div>
      <div><span className={labelClass}>{t('ebom.req.partGroups')}</span><ProcessPicker value={form.partGroups} choices={lists.partGroups.map((g) => String(g.id))} onChange={(partGroups) => onForm({ ...form, partGroups })} label={t('ebom.req.partGroups')} nameOf={(g) => groupName.get(g) ?? g} noneText={t('ebom.req.none')} /></div>
      <div><span className={labelClass}>{t('ebom.req.targets')}</span><ProcessPicker value={form.targets} choices={targets.map((x) => x.code)} onChange={(next) => onForm({ ...form, targets: next })} label={t('ebom.req.targets')} nameOf={(c) => targetName.get(c) ?? c} noneText={t('ebom.req.none')} /></div>
      <label className="block"><span className={labelClass}>{t('ebom.req.note')}</span><input value={form.note} maxLength={1000} onChange={(e) => onForm({ ...form, note: e.target.value })} className={inputClass} /></label>
    </div>
  );
};

/** Pick a required type of the process (or a new one), edit it, then save it on its own. */
const ReqDrawer: React.FC<{ data: EbomProcess; target: string; lists: ReqLists; onSave: (r: ProcessSaveRequest) => void; onClose: () => void }> = ({ data, target, lists, onSave, onClose }) => {
  const { t } = useLanguage();
  const [id, setId] = useState<number | null>(data.req_types[0]?.id ?? null);
  const [form, setForm] = useState(() => formOf(data.req_types[0], target));
  const pick = (next: number | null) => (setId(next), setForm(formOf(data.req_types.find((x) => x.id === next), target)));
  const ok = !!form.name.trim() && (form.categories.length + form.partGroups.length) > 0;
  const toIn = () => ({ id: form.id, name: form.name.trim(), note: form.note.trim(), categories: form.categories, part_groups: form.partGroups.map(Number), targets: form.targets, updated_at: form.updated_at });
  const footer = (
    <div className="flex justify-end gap-2">
      {id !== null && <button type="button" onClick={() => onSave({ title: t('ebom.req.deleteTitle', { name: form.name }), changes: { req_type_deletes: [id] } })} className={buttonClass.danger}>{t('common.delete')}</button>}
      <button type="button" onClick={onClose} className={buttonClass.secondary}>{t('common.cancel')}</button>
      <button type="button" onClick={() => onSave({ title: t('ebom.req.saveTitle', { name: form.name }), changes: { req_types: [toIn()] } })} disabled={!ok} title={ok ? undefined : t('ebom.req.needSource')} className={buttonClass.primary}>{t('ebomParts.groups.next')}</button>
    </div>
  );
  return (
    <Drawer open onClose={onClose} title={t('ebom.req.title')} subtitle={t('ebom.req.subtitle')} footer={footer}>
      <div className="space-y-4 text-xs">
        <select value={id ?? ''} onChange={(e) => pick(e.target.value ? Number(e.target.value) : null)} aria-label={t('ebom.req.pick')} className={inputClass}>
          {data.req_types.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          <option value="">{t('ebom.req.new')}</option>
        </select>
        <ReqForm form={form} onForm={setForm} lists={lists} targets={data.targets} />
      </div>
    </Drawer>
  );
};

/** ④ Required types around the target: met or missing (as last saved), and their editor. */
export const ReqTypesPanel: React.FC<{ data: EbomProcess; target: EbomTarget; lists: ReqLists; canEdit: boolean; onSave: (r: ProcessSaveRequest) => void }> = ({ data, target, lists, canEdit, onSave }) => {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const around = reqTypesAround(data, target.code);
  return (
    <section className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
      <div className="flex items-center gap-2">
        <h4 className="font-bold flex-1">{t('ebom.req.panelTitle')}</h4>
        {canEdit && <button type="button" onClick={() => setOpen(true)} className={buttonClass.secondary}><Settings2 className="w-3.5 h-3.5" /> {t('ebom.req.edit')}</button>}
      </div>
      {around.length === 0 && <p className={MUTED}>{t('ebom.req.noneHere')}</p>}
      {around.flatMap(({ type, targets }) => targets.map((x) => (
        <div key={`${type.id}|${x.target_code}`} className="flex items-center gap-2">
          {x.met ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> : <CircleAlert className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />}
          <span className="font-semibold">{type.name}</span>
          <span className="truncate" title={x.target_code}>{labelOfCode(data.targets, x.target_code)}</span>
          <span className={x.met ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>{t(x.met ? 'ebom.req.met' : 'ebom.req.missing')}</span>
        </div>
      )))}
      {open && <ReqDrawer data={data} target={target.code} lists={lists} onSave={(r) => (setOpen(false), onSave(r))} onClose={() => setOpen(false)} />}
    </section>
  );
};
