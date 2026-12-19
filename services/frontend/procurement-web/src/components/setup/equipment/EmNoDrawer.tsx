import React, { useMemo, useState } from 'react';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../common/Toast';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import { emNoToApi } from '../../../services/masterApi';
import type { EmNoRecord } from '../../../types/equipment';
import { emNoRecord, normalizeEmNo, validateEmNo } from '../../../utils/masterData';
import { FieldError } from '../masterUi';
import { EmNoBudgetText, EmNoCodeField, emNoBudget, emNoCheckText, emNoErrorText } from './EmNoUi';

export type EmNoDraft = Omit<EmNoRecord, 'id'> & { id?: string };

export const newEmNoDraft = (team = ''): EmNoDraft =>
  emNoRecord({ emNo: '', process: '', machine: '', unit: '', assembly: '', element: '', team });

/** Values already used, offered while typing so the same unit / maker is not spelled two ways. */
const usedValues = (records: readonly EmNoRecord[], pick: (r: EmNoRecord) => string | undefined) =>
  [...new Set(records.map(pick).filter((v): v is string => !!v && !!v.trim()))].sort();

/** Process, team and the equipment of an EM No; values already used are offered while typing. */
const EmNoFields: React.FC<{ draft: EmNoDraft; canEdit: boolean; set: (patch: Partial<EmNoDraft>) => void }> = ({ draft, canEdit, set }) => {
  const { t } = useLanguage();
  const { master, processes } = useMasterData();
  const machines = useMemo(() => usedValues(master.emNos, (r) => r.machine), [master.emNos]);
  const units = useMemo(() => usedValues(master.emNos, (r) => r.unit), [master.emNos]);
  const makers = useMemo(() => usedValues(master.emNos, (r) => r.maker), [master.emNos]);
  const processOptions = processes.filter((p) => p.active || p.code === draft.process);
  const teams = master.teams.filter((x) => x.active || x.id === draft.team);

  const text = (key: keyof EmNoDraft, id: string, label: string, opts: { list?: string; upper?: boolean; wide?: boolean } = {}) => (
    <div className={opts.wide ? 'col-span-2' : undefined}>
      <label className={labelClass} htmlFor={id}>{label}</label>
      <input
        id={id}
        list={opts.list}
        value={String(draft[key] ?? '')}
        disabled={!canEdit}
        onChange={(e) => set({ [key]: opts.upper ? e.target.value.toUpperCase() : e.target.value })}
        className={inputClass}
      />
    </div>
  );

  return (
    <div className="grid grid-cols-2 gap-2">
      <div>
        <label className={labelClass} htmlFor="em-process">{t('emNo.field.process')}</label>
        <select id="em-process" value={draft.process} disabled={!canEdit} onChange={(e) => set({ process: e.target.value })} className={inputClass}>
          <option value="">{t('emNo.choose')}</option>
          {processOptions.map((p) => (
            <option key={p.code} value={p.code}>
              {p.code} – {p.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelClass} htmlFor="em-team">{t('emNo.field.team')}</label>
        <select id="em-team" value={draft.team} disabled={!canEdit} onChange={(e) => set({ team: e.target.value })} className={inputClass}>
          <option value="">{t('emNo.choose')}</option>
          {teams.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </div>
      {text('machine', 'em-machine', t('emNo.field.machine'), { list: 'em-machines', upper: true })}
      {text('unit', 'em-unit', t('emNo.field.unit'), { list: 'em-units', upper: true })}
      {text('assembly', 'em-assembly', t('emNo.field.assembly'), { upper: true })}
      {text('maker', 'em-maker', t('emNo.field.maker'), { list: 'em-makers' })}
      {text('element', 'em-element', t('emNo.field.element'), { wide: true })}
      <datalist id="em-machines">{machines.map((m) => <option key={m} value={m} />)}</datalist>
      <datalist id="em-units">{units.map((u) => <option key={u} value={u} />)}</datalist>
      <datalist id="em-makers">{makers.map((m) => <option key={m} value={m} />)}</datalist>
    </div>
  );
};

/** One EM No: the parts read from the code are shown, not edited; the budget is the team's. */
export const EmNoDrawer: React.FC<{ initial: EmNoDraft; canEdit: boolean; onClose: () => void }> = ({ initial, canEdit, onClose }) => {
  const { t } = useLanguage();
  const { master, emIndex, saveBatch } = useMasterData();
  const notify = useToast();
  const [draft, setDraft] = useState<EmNoDraft>(initial);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<EmNoDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const checks = validateEmNo(draft, master, emIndex, draft.id).map((c) => emNoCheckText(t, c));

  const save = async () => {
    const emNo = normalizeEmNo(draft.emNo);
    setSaving(true);
    const problems = await saveBatch('equipment', [emNoToApi({ ...draft, emNo })], []);
    setSaving(false);
    if (problems.length) {
      setServerErrors(problems.map((p) => emNoErrorText(t, p)));
      return;
    }
    notify(t('emNo.saved', { emNo }));
    onClose();
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={draft.id ? draft.emNo : t('emNo.new')}
      subtitle={t('emNo.drawerHint')}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={buttonClass.secondary} onClick={onClose}>
            {canEdit ? t('common.cancel') : t('common.close')}
          </button>
          {canEdit && (
            <button type="button" className={buttonClass.primary} disabled={checks.length > 0 || saving} onClick={() => void save()}>
              {t('common.save')}
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        <EmNoCodeField
          draft={draft}
          disabled={!canEdit || !!draft.id}
          onChange={(emNo) => set(emNoRecord({ ...draft, emNo }))}
        />
        <EmNoFields draft={draft} canEdit={canEdit} set={set} />
        <div>
          <span className={labelClass}>{t('emNo.col.budget')}</span>
          <div className="text-xs text-slate-700 dark:text-slate-200"><EmNoBudgetText budget={emNoBudget(draft, master.teams)} /></div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('emNo.budgetHint')}</p>
        </div>
        <FieldError errors={canEdit ? [...checks, ...serverErrors] : []} />
      </div>
    </Drawer>
  );
};
