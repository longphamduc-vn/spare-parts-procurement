import React, { useState } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useToast } from '../../common/Toast';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import { ChipMultiSelect } from '../../views/settings/masterUi';
import { useProcessName } from '../processNames';
import type { PartConfig } from '../../../types/masterData';
import type { PersonnelMember, PersonnelRole, TeamConfig } from '../../../types/personnel';
import { PERSONNEL_ROLE_ORDER, personnelRoleLabel } from '../../../utils/permissions';
import { allowedProcesses, partName, partOfPerson, processesOf, teamOfPerson } from './peopleModel';

export interface PersonDrawerProps {
  person: PersonnelMember;
  teams: readonly TeamConfig[];
  canEdit: boolean;
  /** Returns an error text, or null when saved. */
  onSave: (id: string, patch: Partial<PersonnelMember>) => Promise<string | null>;
  onClose: () => void;
}

interface Draft {
  team: string;
  role: PersonnelRole;
  processes: string[];
  /** The process worked on now: one of `processes`, or ''. */
  process: string;
}

const draftOf = (p: PersonnelMember): Draft => ({ team: p.team, role: p.role, processes: processesOf(p), process: p.process ?? '' });

interface FieldsProps {
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
  disabled: boolean;
}

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <span className={labelClass}>{label}</span>
    <div className="text-xs text-slate-700 dark:text-slate-200 truncate">{children}</div>
  </div>
);

const TeamRoleFields: React.FC<FieldsProps & { teams: readonly TeamConfig[] }> = ({ draft, onChange, disabled, teams }) => {
  const { t } = useLanguage();
  return (
    <div className="grid grid-cols-2 gap-3">
      <label>
        <span className={labelClass}>{t('setup.people.col.team')}</span>
        <select value={draft.team} onChange={(e) => onChange({ team: e.target.value })} disabled={disabled} className={inputClass}>
          {!teamOfPerson(draft, teams) && <option value={draft.team}>{draft.team || '—'}</option>}
          {teams.map((tm) => <option key={tm.id} value={tm.name}>{tm.name}</option>)}
        </select>
      </label>
      <label>
        <span className={labelClass}>{t('setup.people.col.role')}</span>
        <select value={draft.role} onChange={(e) => onChange({ role: e.target.value as PersonnelRole })} disabled={disabled} className={inputClass}>
          {PERSONNEL_ROLE_ORDER.map((r) => <option key={r} value={r}>{t(`setup.people.role.${r}`, personnelRoleLabel(r))}</option>)}
        </select>
      </label>
    </div>
  );
};

/** Processes within the part's (the team's without a part), then the current one. */
const ProcessFields: React.FC<FieldsProps & { part?: PartConfig; options: readonly string[] }> = ({ draft, onChange, disabled, part, options }) => {
  const { t } = useLanguage();
  const nameOf = useProcessName();
  // A process kept from before stays offered, so it can be taken off.
  const offered = [...options, ...draft.processes.filter((p) => !options.includes(p))];
  const setProcesses = (processes: string[]) =>
    onChange({ processes, process: processes.includes(draft.process) ? draft.process : (processes[0] ?? '') });
  return (
    <section className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
      <span className={labelClass}>{t('setup.people.col.processes')}</span>
      <ChipMultiSelect label={t('setup.people.col.processes')} options={offered.map((value) => ({ value, label: nameOf(value) }))} value={draft.processes} onChange={setProcesses} disabled={disabled} />
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{part ? t('setup.people.processesOfPart', { part: part.name }) : t('setup.people.processesOfTeam')}</p>
      {draft.processes.length > 1 && (
        <label className="block">
          <span className={labelClass}>{t('setup.people.currentProcess')}</span>
          <select value={draft.process} onChange={(e) => onChange({ process: e.target.value })} disabled={disabled} className={inputClass}>
            {draft.processes.map((p) => <option key={p} value={p}>{nameOf(p)}</option>)}
          </select>
        </label>
      )}
    </section>
  );
};

/** A person: team, role, processes (within their part's) and the process worked on now. */
export const PersonDrawer: React.FC<PersonDrawerProps> = ({ person, teams, canEdit, onSave, onClose }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const { parts } = useMasterData();
  const [draft, setDraft] = useState<Draft>(() => draftOf(person));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const part = partOfPerson(person, parts);
  const change = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = async () => {
    setSaving(true);
    setError(null);
    const failed = await onSave(person.id, { team: draft.team, role: draft.role, processes: draft.processes, process: draft.process });
    setSaving(false);
    if (failed) return setError(failed);
    notify(t('setup.people.saved', { name: person.name }));
    onClose();
  };

  const footer = canEdit ? (
    <div className="flex justify-end gap-2">
      <button type="button" onClick={onClose} className={buttonClass.secondary}>{t('common.cancel')}</button>
      <button type="button" onClick={() => void save()} disabled={saving || !draft.team} className={buttonClass.primary}>{t('common.save')}</button>
    </div>
  ) : undefined;

  return (
    <Drawer open onClose={onClose} title={person.name} subtitle={<span className="font-mono">{person.employeeId}</span>} footer={footer}>
      <div className="space-y-4">
        {error && <p role="alert" className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs">{error}</p>}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('setup.people.col.department')}>{person.department || '—'}</Field>
          <Field label={t('setup.people.col.part')}>{partName(person, parts) || t('setup.people.noPart')}</Field>
        </div>
        <p className="-mt-2 text-[11px] text-slate-500 dark:text-slate-400">{t('setup.people.partHint')}</p>
        <TeamRoleFields draft={draft} onChange={change} disabled={!canEdit} teams={teams} />
        <ProcessFields draft={draft} onChange={change} disabled={!canEdit} part={part} options={allowedProcesses(part, teamOfPerson(draft, teams))} />
      </div>
    </Drawer>
  );
};
