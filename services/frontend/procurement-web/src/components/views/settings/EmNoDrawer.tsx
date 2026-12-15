import React, { useMemo, useState } from 'react';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../common/Toast';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import { emNoToApi } from '../../../services/masterApi';
import type { EmNoRecord } from '../../../types/equipment';
import { emNoRecord, normalizeEmNo, validateEmNo } from '../../../utils/masterData';
import { decodeEmNo } from '../../../utils/emNoRule';
import { FieldError } from './masterUi';
import { EmNoBudgetFields, EmNoCodeField, emNoCheckText, emNoErrorText } from './EmNoUi';

export type EmNoDraft = Omit<EmNoRecord, 'id'> & { id?: string };

export const newEmNoDraft = (team = ''): EmNoDraft =>
  emNoRecord({ emNo: '', process: '', modelProduct: '', machine: '', unit: '', assembly: '', element: '', team });

/** Values already used, offered while typing so the same unit / maker is not spelled two ways. */
const usedValues = (records: readonly EmNoRecord[], pick: (r: EmNoRecord) => string | undefined) =>
  [...new Set(records.map(pick).filter((v): v is string => !!v && !!v.trim()))].sort();

/** Process, team and the equipment of an EM No; values already used are offered while typing. */
const EmNoFields: React.FC<{ draft: EmNoDraft; canEdit: boolean; set: (patch: Partial<EmNoDraft>) => void }> = ({ draft, canEdit, set }) => {
  const { t } = useLanguage();
  const { master, lines, processes } = useMasterData();
  const machines = useMemo(() => usedValues(master.emNos, (r) => r.machine), [master.emNos]);
  const units = useMemo(() => usedValues(master.emNos, (r) => r.unit), [master.emNos]);
  const makers = useMemo(() => usedValues(master.emNos, (r) => r.maker), [master.emNos]);
  const line = lines.find((l) => l.id === decodeEmNo(draft.emNo)?.line);
  const processOptions = processes.filter((p) => (line ? line.processes.includes(p.code) : p.active) || p.code === draft.process);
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
      {text('modelProduct', 'em-model', t('emNo.field.model'))}
      {text('shop', 'em-shop', t('emNo.field.shop'))}
      {text('element', 'em-element', t('emNo.field.element'), { wide: true })}
      <datalist id="em-machines">{machines.map((m) => <option key={m} value={m} />)}</datalist>
      <datalist id="em-units">{units.map((u) => <option key={u} value={u} />)}</datalist>
      <datalist id="em-makers">{makers.map((m) => <option key={m} value={m} />)}</datalist>
    </div>
  );
};

/** One EM No: the parts read from the code are shown, not edited; the Budget Team only by ADMIN. */
export const EmNoDrawer: React.FC<{ initial: EmNoDraft; canEdit: boolean; canEditBudget: boolean; onClose: () => void }> = ({
  initial,
  canEdit,
  canEditBudget,
  onClose,
}) => {
  const { t } = useLanguage();
  const { master, lines, emIndex, saveBatch } = useMasterData();
  const notify = useToast();
  const [draft, setDraft] = useState<EmNoDraft>(initial);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  // An untouched Budget Team is left out of the save, so the server keeps it.
  const [budgetTouched, setBudgetTouched] = useState(false);
  const set = (patch: Partial<EmNoDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const checks = validateEmNo(draft, master, emIndex, draft.id).map((c) => emNoCheckText(t, c));

  const save = async () => {
    const emNo = normalizeEmNo(draft.emNo);
    setSaving(true);
    const untouched = budgetTouched ? {} : { budgetCode: undefined, budgetName: undefined };
    const problems = await saveBatch('em-nos', [emNoToApi({ ...draft, emNo, ...untouched })], []);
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
          onChange={(emNo) => {
            const ruleLine = lines.find((l) => l.id === decodeEmNo(emNo)?.line);
            // The line is part of the code: keep the process only if that line runs it.
            const process = ruleLine && !ruleLine.processes.includes(draft.process) ? ruleLine.processes[0] ?? '' : draft.process;
            set({ ...emNoRecord({ ...draft, emNo }), process });
          }}
        />
        <EmNoFields draft={draft} canEdit={canEdit} set={set} />
        <EmNoBudgetFields
          draft={draft}
          teams={master.teams}
          locked={!canEdit || !canEditBudget}
          canReset={canEdit}
          onChange={(patch) => {
            setBudgetTouched(true);
            set(patch);
          }}
        />
        <FieldError errors={canEdit ? [...checks, ...serverErrors] : []} />
      </div>
    </Drawer>
  );
};
