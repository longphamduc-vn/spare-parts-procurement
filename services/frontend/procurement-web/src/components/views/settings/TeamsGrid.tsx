import React, { useCallback, useMemo } from 'react';
import { DataGrid } from '../../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import { useMasterData } from '../../../context/MasterDataContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { useReplenishment } from '../../../context/ReplenishmentContext';
import { useToast } from '../../common/Toast';
import { teamToApi } from '../../../services/masterApi';
import type { TeamConfig } from '../../../types/personnel';
import { teamIdFromCode } from './masterUi';

const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/**
 * Teams in the Excel-like grid. The code is the row key (fixed once saved); the team id is made
 * from it. A team with members or replenishment rules cannot be deleted.
 */
export const TeamsGrid: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { master, processes, lines, saveBatch } = useMasterData();
  const { personnelList, updatePersonnel } = useProcurement();
  const { rules } = useReplenishment();
  const notify = useToast();
  const teams = master.teams;

  const columns = useMemo<GridColumn<TeamConfig>[]>(
    () => [
      {
        key: 'code',
        title: 'Code',
        type: 'text',
        width: 90,
        required: true,
        upper: true,
        get: (t) => t.code,
        validate: (v) => (teamIdFromCode(String(v)) ? null : 'Code: use letters or digits.'),
      },
      { key: 'name', title: 'Name', type: 'text', width: 160, required: true, get: (t) => t.name },
      {
        key: 'leadEmployeeId',
        title: 'Lead',
        type: 'select',
        width: 170,
        apiField: 'lead_employee_id',
        options: personnelList.map((p) => ({ value: p.employeeId, label: p.name })),
        get: (t) => t.leadEmployeeId,
      },
      {
        key: 'assignedProcesses',
        title: 'Processes',
        type: 'multiselect',
        width: 180,
        apiField: 'processes',
        options: processes.map((p) => ({ value: p.code, label: p.name })),
        get: (t) => t.assignedProcesses,
      },
      {
        key: 'assignedLines',
        title: 'Lines',
        type: 'multiselect',
        width: 200,
        apiField: 'lines',
        options: lines.map((l) => ({ value: l.id, label: l.id })),
        get: (t) => t.assignedLines,
        validate: (v, d) => {
          const procs = list(d.assignedProcesses);
          if (!procs.length) return null;
          const idle = list(v).filter((id) => {
            const l = lines.find((x) => x.id === id);
            return l && !l.processes.some((p) => procs.includes(p));
          });
          return idle.length ? `${idle.join(', ')} run none of the team's processes.` : null;
        },
      },
      { key: 'location', title: 'Location', type: 'text', width: 120, get: (t) => t.location },
      { key: 'department', title: 'EMS department', type: 'text', width: 240, get: (t) => t.department ?? '' },
      { key: 'active', title: 'Active', type: 'checkbox', width: 70, get: (t) => t.active },
      {
        key: 'usedBy',
        title: 'Members · rules',
        type: 'text',
        width: 130,
        readOnly: true,
        get: (t) => `${personnelList.filter((p) => p.team === t.name).length} · ${rules.filter((r) => r.team === t.id).length}`,
      },
    ],
    [personnelList, processes, lines, rules],
  );

  const onSave = useCallback(
    async ({ upserts, deletes }: GridChanges): Promise<GridSaveError[]> => {
      // Deletes first checked here: members and rules point at teams the server does not see.
      const blocked: GridSaveError[] = [];
      for (const id of deletes) {
        const t = teams.find((x) => x.id === id);
        if (!t) continue;
        const m = personnelList.filter((p) => p.team === t.name).length;
        const r = rules.filter((x) => x.team === id).length;
        if (m || r) blocked.push({ key: id, field: null, message: `${t.name} still has ${m} member(s) and ${r} rule(s): move them first, or make the team inactive.` });
      }
      if (blocked.length) return blocked;

      const codeOf = new Map<string, string>();
      const renames: { from: string; to: string }[] = [];
      const rows = upserts.map(({ draft, key, isNew }) => {
        const id = isNew ? teamIdFromCode(String(draft.code)) : key;
        codeOf.set(id, String(draft.code));
        const old = teams.find((x) => x.id === id);
        const name = String(draft.name).trim();
        if (old && old.name !== name) renames.push({ from: old.name, to: name });
        const leadId = String(draft.leadEmployeeId ?? '');
        return teamToApi({
          department: String(draft.department ?? ''),
          departmentCode: old?.departmentCode,
          id,
          code: String(draft.code).trim(),
          name,
          leadEmployeeId: leadId,
          leadName: personnelList.find((p) => p.employeeId === leadId)?.name ?? '',
          assignedProcesses: list(draft.assignedProcesses),
          assignedLines: list(draft.assignedLines),
          location: String(draft.location ?? ''),
          active: draft.active === true,
        });
      });
      const problems = await saveBatch('teams', rows, deletes);
      // New rows are keyed by code in the grid: point their errors there.
      if (problems.length) return problems.map((e) => ({ ...e, key: teams.some((x) => x.id === e.key) ? e.key : codeOf.get(e.key) ?? e.key }));

      // Personnel point at teams by name: carry them over on a rename.
      let moved = 0;
      for (const { from, to } of renames) {
        for (const p of personnelList.filter((x) => x.team === from)) {
          updatePersonnel(p.id, { team: to });
          moved++;
        }
      }
      notify(`Saved: ${upserts.length} team(s) added or changed, ${deletes.length} deleted${moved ? ` (${moved} members moved to the new name)` : ''}`);
      return [];
    },
    [teams, personnelList, rules, saveBatch, updatePersonnel, notify],
  );

  return (
    <DataGrid
      label="teams"
      columns={columns}
      rows={teams}
      rowKey={(t) => t.id}
      keyColumn="code"
      canEdit={canEdit}
      onSave={onSave}
      hint="Paste rows from Excel (Code, Name, Lead, Processes, Lines, Location, Active). Lists: codes or names separated by ; or ,. A team with members or rules cannot be deleted."
    />
  );
};
