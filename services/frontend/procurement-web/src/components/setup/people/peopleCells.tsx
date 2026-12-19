import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { Translate } from '../../../i18n/translate';
import type { PersonnelMember, PersonnelRole } from '../../../types/personnel';
import { PERSONNEL_ROLE_ORDER, personnelRoleLabel, roleLabel } from '../../../utils/permissions';
import { DUTIES, DUTY_FUNCTIONS, functionOf } from '../../../utils/duties';
import { ProcessPicker } from '../ProcessPicker';
import { useProcessName } from '../processNames';
import { smallInput } from '../organisation/orgCells';
import { isTeam, nodeText, partsOf, processChoices, shortNames, teamsOf, type OrgIndex, type PersonLine, type PersonValues } from './peopleDraft';
import { dayOf, sourceLabel } from './peopleModel';

export const MUTED = 'text-[10px] text-slate-500 dark:text-slate-400 truncate';
const CHIP = 'px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300';

export interface CellProps {
  line: PersonLine;
  org: OrgIndex;
  disabled: boolean;
  onChange: (patch: Partial<PersonValues>) => void;
}

/** Employee number and name; below, active (ticked: still working) and the title and EMS department code. */
export const PersonCell: React.FC<CellProps> = ({ line, disabled, onChange }) => {
  const { t } = useLanguage();
  const p = line.person;
  const about = [p.title, p.departmentCode].filter(Boolean).join(' · ');
  return (
    <>
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">{p.employeeId}</span>
        <span className="font-semibold text-slate-800 dark:text-slate-100 truncate" title={p.name}>{p.name}</span>
        {line.isNew && <span className={`${CHIP} shrink-0`}>{t('setup.people.edit.new')}</span>}
      </div>
      <div className="flex items-center gap-1.5 min-w-0">
        <label className="inline-flex items-center gap-1 shrink-0 text-[10px] text-slate-600 dark:text-slate-300">
          <input type="checkbox" checked={line.values.isActive} disabled={disabled} onChange={(e) => onChange({ isActive: e.target.checked })} aria-label={t('setup.people.edit.activeOf', { name: p.name })} />
          {t('setup.people.edit.col.active')}
        </label>
        <span className={MUTED} title={about}>{about || '—'}</span>
      </div>
    </>
  );
};

/** "code · name" in a list, the name without the words all its siblings share. */
const optionText = (code: string, short: ReadonlyMap<string, string>): string => {
  const name = short.get(code);
  return name ? `${code} · ${name}` : code;
};

/** The team (TEAM nodes) and, once there is one, the part inside it; a saved team that is not a node stays shown. */
export const PlaceCell: React.FC<CellProps> = ({ line, org, disabled, onChange }) => {
  const { t } = useLanguage();
  const { team, part } = line.values;
  const teams = teamsOf(org);
  const parts = partsOf(org, team);
  const teamNames = shortNames(teams);
  const partNames = shortNames(parts);
  const name = line.person.name;
  return (
    <div className="space-y-1">
      <select value={team} disabled={disabled} onChange={(e) => onChange({ team: e.target.value })} title={team ? nodeText(org, team) : undefined} aria-label={t('setup.people.edit.teamOf', { name })} className={`${smallInput} font-mono`}>
        <option value="">{t('setup.people.edit.noTeam')}</option>
        {team && !isTeam(org, team) && <option value={team}>{t('setup.people.edit.unknownTeam', { team })}</option>}
        {teams.map((n) => <option key={n.code} value={n.code}>{optionText(n.code, teamNames)}</option>)}
      </select>
      {team && (
        <select value={part} disabled={disabled} onChange={(e) => onChange({ part: e.target.value })} title={part ? nodeText(org, part) : undefined} aria-label={t('setup.people.edit.partOf', { name })} className={`${smallInput} font-mono`}>
          <option value="">{t('setup.people.noPart')}</option>
          {part && !parts.some((n) => n.code === part) && <option value={part}>{part}</option>}
          {parts.map((n) => <option key={n.code} value={n.code}>{optionText(n.code, partNames)}</option>)}
        </select>
      )}
    </div>
  );
};

/** The app role, then the lead flag (a lead of their team or part, whatever the role). */
export const RoleCell: React.FC<CellProps> = ({ line, disabled, onChange }) => {
  const { t } = useLanguage();
  const name = line.person.name;
  return (
    <>
      <select value={line.values.role} disabled={disabled} onChange={(e) => onChange({ role: e.target.value as PersonnelRole })} aria-label={t('setup.people.edit.roleOf', { name })} className={smallInput}>
        {PERSONNEL_ROLE_ORDER.map((r) => <option key={r} value={r}>{t(`setup.people.role.${r}`, personnelRoleLabel(r))}</option>)}
      </select>
      <label className="mt-1 inline-flex items-center gap-1 text-[10px] text-slate-600 dark:text-slate-300">
        <input type="checkbox" checked={line.values.isLead} disabled={disabled} onChange={(e) => onChange({ isLead: e.target.checked })} aria-label={t('setup.people.edit.leadOf', { name })} />
        {t('setup.people.edit.lead')}
      </label>
    </>
  );
};

/** The processes picked among the part's (the team's without a part), then the one worked on now. */
export const ProcessesCell: React.FC<CellProps> = ({ line, org, disabled, onChange }) => {
  const { t } = useLanguage();
  const nameOf = useProcessName();
  const { processes, process } = line.values;
  const choices = processChoices(org, line.values);
  if (!choices.length && !processes.length) return <span className="text-slate-500 dark:text-slate-400">{line.values.team ? t('setup.org.teamHasNoProcess') : '—'}</span>;
  return (
    <>
      <ProcessPicker value={processes} choices={choices} disabled={disabled} onChange={(next) => onChange({ processes: next })} label={t('setup.people.edit.processesOf', { name: line.person.name })} />
      {processes.length > 1 && (
        <select value={process} disabled={disabled} onChange={(e) => onChange({ process: e.target.value })} title={t('setup.people.currentProcess')} aria-label={t('setup.people.currentProcess')} className={`${smallInput} mt-1`}>
          {processes.map((p) => <option key={p} value={p}>{t('setup.people.now', { process: nameOf(p) })}</option>)}
        </select>
      )}
    </>
  );
};

/** "Function: task" of a task code; a code not in the catalogue as it is. */
export function dutyLabel(code: string, t: Translate): string {
  const fn = functionOf(code);
  return fn ? t('setup.people.edit.dutyLabel', { function: t(`setup.people.duty.${fn}`), task: t(`setup.people.task.${code}`) }) : code;
}

/** Purchase-side tasks as chips, each with a remove button, and a list to add one (People and Contacts). */
export const DutyChips: React.FC<{ duties: readonly string[]; name: string; disabled: boolean; onChange: (duties: string[]) => void; children?: React.ReactNode }> = ({ duties, name, disabled, onChange, children }) => {
  const { t } = useLanguage();
  const label = (code: string) => dutyLabel(code, t);
  const free = DUTY_FUNCTIONS.map((fn) => ({ fn, codes: DUTIES[fn].filter((c) => !duties.includes(c)) })).filter((g) => g.codes.length);
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('setup.people.edit.dutiesOf', { name })}>
      {duties.map((code) => (
        <span key={code} className={`${CHIP} inline-flex items-center gap-0.5`}>
          {label(code)}
          {!disabled && (
            <button type="button" onClick={() => onChange(duties.filter((d) => d !== code))} aria-label={t('setup.people.edit.removeDuty', { duty: label(code) })} className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700">
              <X className="w-3 h-3" />
            </button>
          )}
        </span>
      ))}
      {!disabled && free.length > 0 && (
        <select value="" onChange={(e) => e.target.value && onChange([...duties, e.target.value])} aria-label={t('setup.people.edit.addDutyOf', { name })} className={`${smallInput} !w-auto`}>
          <option value="">{t('setup.people.edit.addDuty')}</option>
          {free.map((g) => (
            <optgroup key={g.fn} label={t(`setup.people.duty.${g.fn}`)}>
              {g.codes.map((c) => <option key={c} value={c}>{t(`setup.people.task.${c}`)}</option>)}
            </optgroup>
          ))}
        </select>
      )}
      {children}
      {disabled && !duties.length && <span className="text-slate-500 dark:text-slate-400">—</span>}
    </div>
  );
};

/** Purchase-side tasks; the CC once there is a task. */
export const DutiesCell: React.FC<CellProps> = ({ line, disabled, onChange }) => {
  const { t } = useLanguage();
  const { duties, cc } = line.values;
  const name = line.person.name;
  const [ccOpen, setCcOpen] = useState(false);
  const showCc = duties.length > 0 && (cc !== '' || ccOpen);
  return (
    <>
      <DutyChips duties={duties} name={name} disabled={disabled} onChange={(next) => onChange({ duties: next })}>
        {!disabled && duties.length > 0 && !showCc && (
          <button type="button" onClick={() => setCcOpen(true)} aria-label={t('setup.people.edit.ccOf', { name })} className="px-1.5 py-0.5 rounded-lg text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-slate-100 dark:hover:bg-slate-800">
            {t('setup.people.edit.addCc')}
          </button>
        )}
      </DutyChips>
      {showCc && (
        <input value={cc} disabled={disabled} onChange={(e) => onChange({ cc: e.target.value })} title={cc} aria-label={t('setup.people.edit.ccOf', { name })} placeholder="CC" autoFocus={ccOpen && cc === ''} className={`${smallInput} mt-1`} />
      )}
    </>
  );
};

/** Notes: a plain field. */
export const NotesCell: React.FC<CellProps> = ({ line, disabled, onChange }) => {
  const { t } = useLanguage();
  return <input value={line.values.notes} title={line.values.notes || undefined} disabled={disabled} onChange={(e) => onChange({ notes: e.target.value })} aria-label={t('setup.people.edit.notesOf', { name: line.person.name })} className={smallInput} />;
};

/** App role and login of the person, the super admin said first; "No login" without one. */
function loginText(p: PersonnelMember, t: Translate): string {
  if (!p.ssoId) return t('setup.people.noLogin');
  const role = p.isSuperAdmin ? t('users.superAdmin') : p.appRole ? roleLabel(p.appRole) : '';
  return role ? t('setup.people.loginAs', { role, login: p.ssoId }) : p.ssoId;
}

/** When the person was last read from EMS, else when they last signed in. */
function activityText(p: PersonnelMember, t: Translate): string {
  if (p.emsSyncedAt) return t('setup.people.syncedOn', { date: dayOf(p.emsSyncedAt) });
  if (p.lastLoginAt) return t('setup.people.loginOn', { date: dayOf(p.lastLoginAt) });
  return '';
}

/** Read only: e-mail and login with the app role; the source and the last EMS sync below. */
export const InfoCell: React.FC<{ person: PersonnelMember }> = ({ person: p }) => {
  const { t } = useLanguage();
  const top = [p.email, loginText(p, t)].filter(Boolean).join(' · ');
  const below = [sourceLabel(p.source, t), activityText(p, t)].filter(Boolean).join(' · ');
  return (
    <>
      <div className="truncate text-slate-700 dark:text-slate-200" title={top}>{top}</div>
      <div className={MUTED} title={below}>{below}</div>
    </>
  );
};
