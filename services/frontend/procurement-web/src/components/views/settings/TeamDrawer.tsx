import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useReplenishment } from '../../../context/ReplenishmentContext';
import { useToast } from '../../common/Toast';
import { useConfirm } from '../../common/Confirm';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import type { TeamConfig } from '../../../types/personnel';
import { ChipMultiSelect, FieldError, teamIdFromCode } from './masterUi';

/** The team being added or edited; originalName finds its members when the name changes. */
export interface TeamEditing {
  draft: TeamConfig;
  isNew: boolean;
  originalName: string;
}

export const emptyTeam = (): TeamConfig => ({
  id: '',
  name: '',
  code: '',
  leadName: '',
  leadEmployeeId: '',
  assignedProcesses: [],
  assignedLines: [],
  location: '',
  active: true,
});

/** Settings › Organisation: add or edit a team (processes, lines, lead, department), or delete an empty one. */
export const TeamDrawer: React.FC<{ editing: TeamEditing; onClose: () => void }> = ({ editing, onClose }) => {
  const { t } = useLanguage();
  const { personnelList, updatePersonnel } = useProcurement();
  const { departments, master, parts, processes, lines, upsertTeam, removeTeam } = useMasterData();
  const { rules } = useReplenishment();
  const notify = useToast();
  const confirm = useConfirm();
  const [teamDraft, setDraft] = useState<TeamConfig>(editing.draft);
  const setTeamDraft = (patch: Partial<TeamConfig>) => setDraft((d) => ({ ...d, ...patch }));

  const membersOf = (t: TeamConfig) => personnelList.filter((p) => p.team === t.name);
  const rulesOf = (t: TeamConfig) => rules.filter((r) => r.team === t.id).length;

  const teamErrors: string[] = [];
  if (teamDraft) {
    if (!teamDraft.name.trim()) teamErrors.push('Name is required');
    if (!teamDraft.code.trim()) teamErrors.push('Code is required');
    if (master.teams.some((t) => t.id !== teamDraft.id && t.name.trim().toLowerCase() === teamDraft.name.trim().toLowerCase())) {
      teamErrors.push('Another team has this name');
    }
    if (editing.isNew && master.teams.some((t) => t.id === teamIdFromCode(teamDraft.code))) {
      teamErrors.push('Another team has this code');
    }
  }

  const lineOptions = lines
    .filter(
      (l) =>
        (l.active || teamDraft?.assignedLines.includes(l.id)) &&
        (!teamDraft?.assignedProcesses.length || l.processes.some((p) => teamDraft.assignedProcesses.includes(p))),
    )
    .map((l) => ({ value: l.id, label: l.id.replace('Line ', ''), hint: l.processes.join(', ') }));
  const processOptions = processes
    .filter((p) => p.active || teamDraft?.assignedProcesses.includes(p.code))
    .map((p) => ({ value: p.code, hint: p.name }));
  const leadOptions = teamDraft
    ? personnelList.filter(
        (p) => p.isActive && (p.team === editing.originalName || p.team === teamDraft.name || p.employeeId === teamDraft.leadEmployeeId),
      )
    : [];

  const saveTeam = () => {
    if (!teamDraft) return;
    // A team is not dropped while active people or parts are in it: move them first.
    if (!editing.isNew && !teamDraft.active) {
      const people = membersOf(teamDraft).filter((p) => p.isActive).length;
      const ps = parts.filter((p) => p.team === teamDraft.id && p.active).length;
      if (people || ps) {
        notify(`${teamDraft.name} still has ${people} active people and ${ps} active parts: move them first.`, { tone: 'warning' });
        return;
      }
    }
    const team: TeamConfig = {
      ...teamDraft,
      id: editing.isNew ? teamIdFromCode(teamDraft.code) : teamDraft.id,
      name: teamDraft.name.trim(),
      code: teamDraft.code.trim(),
      leadName: personnelList.find((p) => p.employeeId === teamDraft.leadEmployeeId)?.name ?? teamDraft.leadName,
    };
    upsertTeam(team);
    let moved = 0;
    if (!editing.isNew && editing.originalName !== team.name) {
      for (const p of personnelList.filter((x) => x.team === editing.originalName)) {
        updatePersonnel(p.id, { team: team.name });
        moved++;
      }
    }
    notify(`Saved ${team.name}${moved ? ` (${moved} members moved)` : ''}`);
    onClose();
  };

  const deleteTeamBlocked =
    teamDraft && !editing.isNew && (membersOf(teamDraft).length || rulesOf(teamDraft) || parts.some((p) => p.team === teamDraft.id))
      ? `Has ${parts.filter((p) => p.team === teamDraft.id).length} part(s), ${membersOf(teamDraft).length} member(s), ${rulesOf(teamDraft)} rule(s). Make it inactive instead.`
      : null;

  const deleteTeam = async () => {
    if (!teamDraft || deleteTeamBlocked) return;
    if (!(await confirm({ title: `Delete team ${teamDraft.name}?`, danger: true, confirmLabel: 'Delete' }))) return;
    removeTeam(teamDraft.id);
    notify(`Deleted ${teamDraft.name}`);
    onClose();
  };

  return (
    <Drawer
      open
      onClose={() => onClose()}
      title={editing.isNew ? 'Add Team' : `Edit ${teamDraft?.name ?? ''}`}
      subtitle="Set the team's processes, lines, and lead."
      footer={
        teamDraft && (
          <div className="flex items-center justify-between gap-2">
            {!editing.isNew ? (
              <button
                type="button"
                disabled={!!deleteTeamBlocked}
                title={deleteTeamBlocked ?? undefined}
                onClick={deleteTeam}
                className="flex items-center gap-1 px-3 py-2 text-xs font-semibold text-rose-600 disabled:text-slate-300"
              >
                <Trash2 className="w-3.5 h-3.5" /> {t('common.delete')}
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => onClose()} className={buttonClass.secondary}>
                {t('common.cancel')}
              </button>
              <button type="button" disabled={teamErrors.length > 0} onClick={saveTeam} className={buttonClass.primary}>
                {t('common.save')}
              </button>
            </div>
          </div>
        )
      }
    >
      {teamDraft && (
        <div className="space-y-4">
          <FieldError errors={teamErrors} />
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className={labelClass}>Team name *</label>
              <input className={inputClass} value={teamDraft.name} onChange={(e) => setTeamDraft({ name: e.target.value })} />
            </div>
            <div>
              <label className={labelClass}>Short code *</label>
              <input
                className={`${inputClass} font-mono uppercase`}
                disabled={!editing.isNew}
                value={teamDraft.code}
                onChange={(e) => setTeamDraft({ code: e.target.value.toUpperCase() })}
              />
            </div>
            <div className="col-span-2">
              <label className={labelClass} htmlFor="team-dept">Department</label>
              <select
                id="team-dept"
                className={inputClass}
                value={teamDraft.deptCode ?? ''}
                onChange={(e) => setTeamDraft({ deptCode: e.target.value || undefined })}
              >
                <option value="">—</option>
                {departments.filter((d) => d.kind === 'TECH' && (d.active || d.code === teamDraft.deptCode)).map((d) => (
                  <option key={d.code} value={d.code}>{d.name} ({d.code})</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Lead</label>
              <select
                className={inputClass}
                value={teamDraft.leadEmployeeId}
                onChange={(e) => setTeamDraft({ leadEmployeeId: e.target.value })}
              >
                <option value="">None</option>
                {leadOptions.map((p) => (
                  <option key={p.employeeId} value={p.employeeId}>
                    {p.name} ({p.role})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className={labelClass}>Processes handled (empty = all)</label>
            <ChipMultiSelect
              label="Processes"
              options={processOptions}
              value={teamDraft.assignedProcesses}
              onChange={(assignedProcesses) => setTeamDraft({ assignedProcesses })}
            />
          </div>
          <div>
            <label className={labelClass}>Lines handled (empty = all)</label>
            <ChipMultiSelect
              label="Lines"
              options={lineOptions}
              value={teamDraft.assignedLines}
              onChange={(assignedLines) => setTeamDraft({ assignedLines })}
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={teamDraft.active}
              onChange={(e) => setTeamDraft({ active: e.target.checked })}
            />
            <span>Active</span>
          </label>
        </div>
      )}
    </Drawer>
  );
};
