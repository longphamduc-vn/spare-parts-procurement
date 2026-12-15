import React, { useState } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import type { Translate } from '../../../i18n/translate';
import { useToast } from '../../common/Toast';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import { ChipMultiSelect, CodeTags, FieldError } from '../../views/settings/masterUi';
import type { EmNoRecord } from '../../../types/equipment';
import type { LineConfig, ProcessConfig } from '../../../types/masterData';
import { EquipmentKindBadge } from './equipmentUi';

export interface LineDrawerProps {
  line: LineConfig;
  /** EM Nos on the line: a process they use cannot be taken off. */
  emNos: readonly EmNoRecord[];
  /** Codes of the teams that work on the line. */
  teams: readonly string[];
  processOptions: readonly ProcessConfig[];
  canEdit: boolean;
  /** An error text, or null when saved. */
  onSave: (line: LineConfig) => Promise<string | null>;
  onClose: () => void;
}

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <span className={labelClass}>{label}</span>
    <div className="text-xs text-slate-700 dark:text-slate-200">{children}</div>
  </div>
);

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v) => b.includes(v));

/** "A1, A2; A1" as ["A1", "A2"]: trimmed, no repeats. */
export const modelList = (text: string): string[] => [...new Set(text.split(/[,;]/).map((s) => s.trim()).filter(Boolean))];

interface LineDraft {
  processes: string[];
  /** Models as typed, e.g. "A1, A2". */
  models: string;
  active: boolean;
}

/** Why the picked processes cannot be saved: none, or EM Nos on the line use one taken off. */
function lineChecks(t: Translate, processes: readonly string[], emNos: readonly EmNoRecord[]): string[] {
  const stranded = emNos.filter((r) => !processes.includes(r.process));
  const codes = [...new Set(stranded.map((r) => r.process))];
  return [
    ...(processes.length ? [] : [t('setup.equipment.line.noProcess')]),
    ...(codes.length ? [t('setup.equipment.line.stranded', { n: stranded.length, processes: codes.join(', ') })] : []),
  ];
}

interface LineFieldsProps {
  line: LineConfig;
  emNos: number;
  teams: readonly string[];
  options: readonly { value: string; label: string }[];
  draft: LineDraft;
  onChange: (draft: LineDraft) => void;
  canEdit: boolean;
}

const LineFields: React.FC<LineFieldsProps> = ({ line, emNos, teams, options, draft, onChange, canEdit }) => {
  const { t } = useLanguage();
  return (
    <>
      <div className="grid grid-cols-3 gap-3">
        <Field label={t('emNo.col.factory')}>{line.factoryId || '—'}</Field>
        <Field label={t('emNo.col.floor')}>{line.floor || '—'}</Field>
        <Field label={t('setup.equipment.line.emNos')}>{emNos}</Field>
      </div>
      <Field label={t('setup.equipment.line.teams')}>
        <CodeTags codes={teams} max={20} empty={t('setup.equipment.noTeam')} />
      </Field>
      <div>
        <span className={labelClass}>{t('setup.equipment.line.processes')}</span>
        <ChipMultiSelect
          label={t('setup.equipment.line.processes')}
          options={options}
          value={draft.processes}
          onChange={(processes) => onChange({ ...draft, processes })}
          disabled={!canEdit}
        />
      </div>
      <label className="block">
        <span className={labelClass}>{t('setup.equipment.line.models')}</span>
        <input
          type="text"
          value={draft.models}
          disabled={!canEdit}
          onChange={(e) => onChange({ ...draft, models: e.target.value })}
          placeholder={t('setup.equipment.line.modelsHint')}
          className={inputClass}
        />
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={draft.active} disabled={!canEdit} onChange={(e) => onChange({ ...draft, active: e.target.checked })} />
        {t('setup.equipment.line.active')}
      </label>
    </>
  );
};

/** One line: the processes it runs (they limit its EM Nos and purchases), the models it makes and whether it is active. */
export const LineDrawer: React.FC<LineDrawerProps> = ({ line, emNos, teams, processOptions, canEdit, onSave, onClose }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const [draft, setDraft] = useState<LineDraft>({ processes: [...line.processes], models: (line.models ?? []).join(', '), active: line.active });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { processes, active } = draft;
  const models = modelList(draft.models);

  const checks = lineChecks(t, processes, emNos);
  const changed = !sameList(processes, line.processes) || models.join() !== (line.models ?? []).join() || active !== line.active;
  // Active processes, plus inactive ones the line still has, so they can be taken off.
  const options = processOptions.filter((p) => p.active || processes.includes(p.code)).map((p) => ({ value: p.code, label: p.name }));

  const save = async () => {
    setSaving(true);
    setError(null);
    const failed = await onSave({ ...line, processes, models, active });
    setSaving(false);
    if (failed) return setError(failed);
    notify(t('setup.equipment.line.saved', { line: line.id }));
    onClose();
  };

  const footer = (
    <div className="flex justify-end gap-2">
      <button type="button" onClick={onClose} className={buttonClass.secondary}>
        {canEdit ? t('common.cancel') : t('common.close')}
      </button>
      {canEdit && (
        <button type="button" onClick={() => void save()} disabled={saving || !changed || checks.length > 0} className={buttonClass.primary}>
          {t('common.save')}
        </button>
      )}
    </div>
  );

  return (
    <Drawer
      open
      onClose={onClose}
      title={<span className="inline-flex items-center gap-2"><EquipmentKindBadge kind="line" /> <span className="font-mono">{line.id}</span></span>}
      subtitle={t('setup.equipment.line.subtitle')}
      footer={footer}
    >
      <div className="space-y-4 text-xs">
        {error && <p role="alert" className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">{error}</p>}
        <LineFields line={line} emNos={emNos.length} teams={teams} options={options} draft={draft} onChange={setDraft} canEdit={canEdit} />
        <FieldError errors={canEdit ? checks : []} />
      </div>
    </Drawer>
  );
};
