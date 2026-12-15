import React, { useCallback, useMemo } from 'react';
import { DataGrid } from '../../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import { useMasterData } from '../../../context/MasterDataContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { useReplenishment } from '../../../context/ReplenishmentContext';
import { useToast } from '../../common/Toast';
import { partToApi, processToApi, teamToApi, unitToApi } from '../../../services/masterApi';
import { teamIdFromCode } from './masterUi';

type OrgLevel = 'PROCESS' | 'TEAM' | 'PART' | 'UNIT';

interface OrgGridRow {
  level: OrgLevel;
  code: string;
  /** Team id (for TEAM) or code (for PROCESS / PART / UNIT). */
  entityId: string;
  name: string;
  /** Parent code: empty for PROCESS/TEAM, team code for PART, part code for UNIT. */
  parent: string;
  /** Name of the parent department (Team for PART, Part for UNIT). */
  parentName: string;
  /** Team name (for TEAM, PART, and UNIT). */
  teamName: string;
  sortOrder: number | '';
  processes: string[];
  lines: string[];
  leadEmployeeId: string;
  department: string;
  active: boolean;
  note: string;
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const text = (v: unknown) => String(v ?? '').trim();

/**
 * Spreadsheet for Process › Team › Part › Unit: the columns of the EMS load
 * (DepartmentImportModal) plus the leader of each department.
 * Processes come first, then each Team followed by its Parts and Units.
 * Changes across all four levels are saved together in dependency order.
 */
/** Processes are saved by ADMIN, teams / parts / units by LEC (docs/plans/permissions-plan.md). */
export const OrganisationGrid: React.FC<{ canEditProcesses: boolean; canEditOrg: boolean }> = ({
  canEditProcesses,
  canEditOrg,
}) => {
  const { master, parts, units, processes, usage, saveBatch } = useMasterData();
  const { personnelList, updatePersonnel } = useProcurement();
  const { rules } = useReplenishment();
  const notify = useToast();

  const teamCodeById = useMemo(
    () => new Map(master.teams.map((t) => [t.id, t.departmentCode || t.code || t.id])),
    [master.teams],
  );
  const teamNameById = useMemo(() => new Map(master.teams.map((t) => [t.id, t.name])), [master.teams]);

  const rows = useMemo<OrgGridRow[]>(() => {
    const out: OrgGridRow[] = [];

    // 1. Processes first
    for (const pr of [...processes].sort((a, b) => a.sortOrder - b.sortOrder)) {
      out.push({
        level: 'PROCESS',
        code: pr.code,
        entityId: pr.code,
        name: pr.name,
        parent: '',
        parentName: '',
        teamName: '',
        sortOrder: pr.sortOrder,
        processes: [],
        lines: [],
        leadEmployeeId: '',
        // A process has no EMS department: its name sits in the one name column.
        department: pr.name,
        active: pr.active,
        note: pr.note ?? '',
      });
    }

    const pushPartAndUnits = (p: (typeof parts)[number], parentCode: string, teamLabel: string) => {
      out.push({
        level: 'PART',
        code: p.code,
        entityId: p.code,
        name: p.name,
        parent: parentCode,
        parentName: teamLabel,
        teamName: teamLabel,
        sortOrder: '',
        processes: p.processes,
        lines: [],
        leadEmployeeId: p.leadEmployeeId ?? '',
        department: p.department ?? '',
        active: p.active,
        note: p.note ?? '',
      });
      for (const u of units.filter((x) => x.part === p.code)) {
        out.push({
          level: 'UNIT',
          code: u.code,
          entityId: u.code,
          name: u.name,
          parent: p.code,
          parentName: p.name,
          teamName: teamLabel,
          sortOrder: '',
          processes: [],
          lines: [],
          leadEmployeeId: u.leadEmployeeId ?? '',
          department: u.department ?? '',
          active: u.active,
          note: u.note ?? '',
        });
      }
    };

    // 2. Teams -> Parts -> Units
    for (const t of master.teams) {
      const tCode = t.departmentCode || t.code || t.id;
      out.push({
        level: 'TEAM',
        code: tCode,
        entityId: t.id,
        name: t.name,
        parent: '',
        parentName: '',
        teamName: t.name,
        sortOrder: '',
        processes: t.assignedProcesses,
        lines: t.assignedLines,
        leadEmployeeId: t.leadEmployeeId,
        department: t.department ?? '',
        active: t.active,
        note: t.location ?? '',
      });
      for (const p of parts.filter((x) => x.team === t.id)) {
        pushPartAndUnits(p, tCode, t.name);
      }
    }

    // Parts not linked to any existing team
    for (const p of parts.filter((p) => !p.team || !teamCodeById.has(p.team))) {
      pushPartAndUnits(p, p.team ?? '', p.team ? (teamNameById.get(p.team) ?? '') : '');
    }

    // Units whose part is missing
    const partCodes = new Set(parts.map((p) => p.code));
    for (const u of units.filter((x) => !partCodes.has(x.part))) {
      out.push({
        level: 'UNIT',
        code: u.code,
        entityId: u.code,
        name: u.name,
        parent: u.part,
        parentName: '',
        teamName: '',
        sortOrder: '',
        processes: [],
        lines: [],
        leadEmployeeId: u.leadEmployeeId ?? '',
        department: u.department ?? '',
        active: u.active,
        note: u.note ?? '',
      });
    }

    return out;
  }, [processes, master.teams, parts, units, teamCodeById, teamNameById]);

  const columns = useMemo<GridColumn<OrgGridRow>[]>(
    () => [
      {
        key: 'level',
        title: 'Level',
        type: 'select',
        width: 95,
        required: true,
        options: [
          { value: 'PROCESS', label: 'PROCESS' },
          { value: 'TEAM', label: 'TEAM' },
          { value: 'PART', label: 'PART' },
          { value: 'UNIT', label: 'UNIT' },
        ],
        get: (r) => r.level,
      },
      {
        key: 'code',
        title: 'Department Code',
        type: 'text',
        width: 115,
        required: true,
        upper: true,
        get: (r) => r.code,
        validate: (v, d) => {
          const code = text(v).toUpperCase();
          if (d.level === 'PROCESS' && !/^[A-Z0-9_-]{1,10}$/.test(code)) {
            return 'Process code: 1-10 capital letters, digits, - or _.';
          }
          if (d.level === 'TEAM' && !teamIdFromCode(code)) {
            return 'Team code: use letters or digits.';
          }
          return null;
        },
      },
      {
        key: 'department',
        title: 'Department Name - EMS',
        type: 'text',
        width: 260,
        get: (r) => r.department,
        validate: (v, d) => (d.level === 'PROCESS' && !text(v) ? 'A process needs a name.' : null),
      },
      {
        key: 'parent',
        title: 'Parent Code',
        type: 'text',
        width: 120,
        upper: true,
        get: (r) => r.parent,
        validate: (v, d) => {
          const val = text(v);
          if ((d.level === 'PROCESS' || d.level === 'TEAM') && val) return `${d.level} should not have a parent.`;
          if (d.level === 'UNIT' && !val) return 'UNIT requires a parent Part code.';
          return null;
        },
      },
      {
        key: 'parentName',
        title: 'Department Parent',
        type: 'text',
        width: 175,
        readOnly: true,
        get: (r) => r.parentName,
      },
      {
        key: 'teamName',
        title: 'Team',
        type: 'text',
        width: 195,
        readOnly: true,
        get: (r) => r.teamName,
      },
      {
        key: 'processes',
        title: 'Process',
        type: 'multiselect',
        width: 165,
        options: processes.map((p) => ({ value: p.code, label: p.name })),
        get: (r) => r.processes,
      },
      {
        key: 'leadEmployeeId',
        title: 'Leader of Department',
        type: 'select',
        width: 150,
        options: personnelList.map((p) => ({ value: p.employeeId, label: p.name })),
        get: (r) => r.leadEmployeeId,
        validate: (v, d) => (text(v) && d.level === 'PROCESS' ? 'A PROCESS has no leader.' : null),
      },
      {
        key: 'sortOrder',
        title: 'Order',
        type: 'number',
        width: 70,
        get: (r) => r.sortOrder,
      },
    ],
    [processes, personnelList],
  );

  const onSave = useCallback(
    async ({ upserts, deletes }: GridChanges): Promise<GridSaveError[]> => {
      const storedByCode = new Map(rows.map((r) => [r.code, r]));
      const errors: GridSaveError[] = [];

      const deleteProcessCodes: string[] = [];
      const deleteTeamIds: string[] = [];
      const deletePartCodes: string[] = [];
      const deleteUnitCodes: string[] = [];

      for (const code of deletes) {
        const old = storedByCode.get(code);
        if (!old) continue;
        if (old.level === 'PROCESS') {
          const u = usage.process.get(old.code);
          if (u && u.lines + u.teams + u.emNos > 0) {
            errors.push({
              key: code,
              field: null,
              message: `Process ${old.code} is in use (${u.lines} lines, ${u.teams} teams, ${u.emNos} EM Nos): make it inactive instead.`,
            });
            continue;
          }
          deleteProcessCodes.push(old.code);
        } else if (old.level === 'TEAM') {
          const t = master.teams.find((x) => x.id === old.entityId);
          if (t) {
            const m = personnelList.filter((p) => p.team === t.name).length;
            const r = rules.filter((x) => x.team === t.id).length;
            if (m || r) {
              errors.push({
                key: code,
                field: null,
                message: `${t.name} has ${m} member(s) and ${r} rule(s): move them first, or make it inactive.`,
              });
              continue;
            }
          }
          deleteTeamIds.push(old.entityId);
        } else if (old.level === 'PART') {
          deletePartCodes.push(old.code);
        } else {
          deleteUnitCodes.push(old.code);
        }
      }
      if (errors.length) return errors;

      const teamIdByCode = new Map<string, string>();
      for (const t of master.teams) {
        if (deleteTeamIds.includes(t.id)) continue;
        for (const k of [t.departmentCode, t.code, t.id]) {
          if (k) teamIdByCode.set(k.toUpperCase(), t.id);
        }
      }

      const processUpserts: ReturnType<typeof processToApi>[] = [];
      const teamUpserts: ReturnType<typeof teamToApi>[] = [];
      const partUpserts: ReturnType<typeof partToApi>[] = [];
      const unitUpserts: ReturnType<typeof unitToApi>[] = [];
      const renames: { from: string; to: string }[] = [];

      // 1. Processes
      let nextOrder = processes.length + 1;
      for (const { draft, key, isNew } of upserts) {
        if (draft.level !== 'PROCESS') continue;
        const code = text(draft.code).toUpperCase();
        const oldProcess = isNew ? undefined : processes.find((x) => x.code === key);
        const sortOrder = typeof draft.sortOrder === 'number' && !Number.isNaN(draft.sortOrder) ? draft.sortOrder : nextOrder++;
        processUpserts.push(
          processToApi({
            code,
            name: text(draft.department),
            sortOrder,
            active: oldProcess?.active ?? true,
            note: oldProcess?.note,
          }),
        );
      }

      // 2. Teams
      for (const { draft, key, isNew } of upserts) {
        if (draft.level !== 'TEAM') continue;
        const code = text(draft.code).toUpperCase();
        const stored = isNew ? undefined : storedByCode.get(key);
        const id = stored ? stored.entityId : teamIdFromCode(code);
        const old = master.teams.find((x) => x.id === id);
        const name = text(draft.department) || old?.name || code;
        if (old && old.name !== name) renames.push({ from: old.name, to: name });
        const leadId = text(draft.leadEmployeeId);
        teamIdByCode.set(code, id);
        teamIdByCode.set(id.toUpperCase(), id);
        teamUpserts.push(
          teamToApi({
            id,
            code,
            name,
            leadEmployeeId: leadId,
            leadName: personnelList.find((p) => p.employeeId === leadId)?.name ?? '',
            assignedProcesses: list(draft.processes),
            assignedLines: old?.assignedLines ?? [],
            location: old?.location ?? '',
            department: text(draft.department) || undefined,
            departmentCode: old?.departmentCode,
            active: old?.active ?? true,
          }),
        );
      }

      const validParts = new Set(parts.filter((p) => !deletePartCodes.includes(p.code)).map((p) => p.code.toUpperCase()));

      // 3. Parts
      for (const { draft, key, isNew } of upserts) {
        if (draft.level !== 'PART') continue;
        const code = text(draft.code).toUpperCase();
        const parentRaw = text(draft.parent).toUpperCase();
        const teamId = parentRaw ? teamIdByCode.get(parentRaw) : undefined;
        if (parentRaw && !teamId) {
          errors.push({ key: code, field: 'parent', message: `Unknown parent team "${parentRaw}".` });
          continue;
        }
        const old = isNew ? undefined : parts.find((p) => p.code === key);
        validParts.add(code);
        partUpserts.push(
          partToApi({
            ...old,
            code,
            name: text(draft.department) || old?.name || code,
            team: teamId,
            processes: list(draft.processes),
            leadEmployeeId: text(draft.leadEmployeeId) || undefined,
            department: text(draft.department) || undefined,
            departmentId: old?.departmentId,
            active: old?.active ?? true,
            note: old?.note,
          }),
        );
      }

      // 4. Units
      for (const { draft, key, isNew } of upserts) {
        if (draft.level !== 'UNIT') continue;
        const code = text(draft.code).toUpperCase();
        const parentCode = text(draft.parent).toUpperCase();
        if (!parentCode || !validParts.has(parentCode)) {
          errors.push({ key: code, field: 'parent', message: `Unknown parent part "${parentCode || '(empty)'}".` });
          continue;
        }
        const old = isNew ? undefined : units.find((u) => u.code === key);
        unitUpserts.push(
          unitToApi({
            ...old,
            code,
            name: text(draft.department) || old?.name || code,
            part: parentCode,
            leadEmployeeId: text(draft.leadEmployeeId) || undefined,
            department: text(draft.department) || undefined,
            departmentId: old?.departmentId,
            active: old?.active ?? true,
            note: old?.note,
          }),
        );
      }

      const processChanged = processUpserts.length > 0 || deleteProcessCodes.length > 0;
      const orgChanged = teamUpserts.length + partUpserts.length + unitUpserts.length
        + deleteTeamIds.length + deletePartCodes.length + deleteUnitCodes.length > 0;
      if (processChanged && !canEditProcesses) {
        errors.push({ key: String(processUpserts[0]?.code ?? deleteProcessCodes[0]), field: null, message: 'Processes are maintained by ADMIN.' });
      }
      if (orgChanged && !canEditOrg) {
        const key = String(teamUpserts[0]?.code ?? partUpserts[0]?.code ?? unitUpserts[0]?.code ?? deleteTeamIds[0] ?? deletePartCodes[0] ?? deleteUnitCodes[0]);
        errors.push({ key, field: null, message: 'Teams, parts and units are maintained by LEC.' });
      }
      if (errors.length) return errors;

      // Upserts: process -> team -> part -> unit
      if (processUpserts.length) {
        const errs = await saveBatch('processes', processUpserts, []);
        if (errs.length) return errs;
      }
      if (teamUpserts.length) {
        const errs = await saveBatch('teams', teamUpserts, []);
        if (errs.length) return errs;
      }
      if (partUpserts.length) {
        const errs = await saveBatch('parts', partUpserts, []);
        if (errs.length) return errs;
      }
      if (unitUpserts.length) {
        const errs = await saveBatch('units', unitUpserts, []);
        if (errs.length) return errs;
      }

      // Deletes: unit -> part -> team -> process
      if (deleteUnitCodes.length) {
        const errs = await saveBatch('units', [], deleteUnitCodes);
        if (errs.length) return errs;
      }
      if (deletePartCodes.length) {
        const errs = await saveBatch('parts', [], deletePartCodes);
        if (errs.length) return errs;
      }
      if (deleteTeamIds.length) {
        const errs = await saveBatch('teams', [], deleteTeamIds);
        if (errs.length) return errs;
      }
      if (deleteProcessCodes.length) {
        const errs = await saveBatch('processes', [], deleteProcessCodes);
        if (errs.length) return errs;
      }

      for (const r of renames) {
        for (const p of personnelList.filter((x) => x.team === r.from)) {
          updatePersonnel(p.id, { team: r.to });
        }
      }

      notify(`Saved: ${upserts.length} added or changed, ${deletes.length} deleted`);
      return [];
    },
    [rows, processes, master.teams, parts, units, usage, personnelList, rules, saveBatch, updatePersonnel, notify, canEditProcesses, canEditOrg],
  );

  return (
    <DataGrid
      label="organisation"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.code}
      keyColumn="code"
      canEdit={canEditProcesses || canEditOrg}
      height={500}
      onSave={onSave}
      hint="Process › Team › Part › Unit spreadsheet. Edit cells directly or paste rows (Level: PROCESS / TEAM / PART / UNIT, Department Code, Department Name - EMS, Parent Code, Process, Leader of Department, Order). Lines, Active and Note stay as they are."
    />
  );
};
