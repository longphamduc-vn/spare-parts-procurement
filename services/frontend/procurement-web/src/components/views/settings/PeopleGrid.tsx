import React, { useCallback, useMemo } from 'react';
import { DataGrid } from '../../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import { useAuth } from '../../../context/AuthContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../common/Toast';
import { ApiError, personnelApi } from '../../../services/procurementApi';
import { toApi } from '../../../services/personnelSync';
import type { PersonnelMember, PersonnelRole, TeamConfig } from '../../../types';
import type { PartConfig } from '../../../types/masterData';
import type { Translate } from '../../../i18n/translate';
import { PERSONNEL_ROLE_ORDER, personnelRoleLabel } from '../../../utils/permissions';
import { joinCodes, personnelErrorText, processesOf, splitCodes } from '../../../utils/personnelImport';
import { partOfPerson } from '../../setup/people/peopleModel';

const text = (v: unknown) => String(v ?? '').trim();

interface CheckData {
  teamsList: readonly TeamConfig[];
  parts: readonly PartConfig[];
  personnelList: readonly PersonnelMember[];
}

/** A row's processes outside the allowed ones, said in words; none allowed (unknown team) checks nothing. */
const outsideText = (value: unknown, allowed: readonly string[], message: string): string | null =>
  splitCodes(value).some((p) => allowed.length > 0 && !allowed.includes(p)) ? message : null;

/**
 * Grid checks of a row's processes: within the person's part's (the part is not a grid column: it
 * comes from the stored person), else within the team's; the current one among them.
 */
const processChecks = ({ teamsList, parts, personnelList }: CheckData, t: Translate) => ({
  processes: (value: unknown, draft: Record<string, unknown>) => {
    const part = partOfPerson(personnelList.find((p) => p.employeeId === text(draft.employeeId)) ?? {}, parts);
    if (part) return outsideText(value, part.processes, t('personnel.notInPart', { part: part.name, allowed: joinCodes(part.processes) }));
    const allowed = teamsList.find((tm) => tm.name === text(draft.team))?.assignedProcesses ?? [];
    return outsideText(value, allowed, t('personnel.notInTeam', 'Not a process of the team ({{allowed}})', { allowed: joinCodes(allowed) }));
  },
  process: (value: unknown, draft: Record<string, unknown>) =>
    text(value) && !splitCodes(draft.processes).includes(text(value))
      ? t('personnel.error.processNotInList', "The current process must be one of the person's processes.")
      : null,
});

/**
 * People in the Excel-like grid. Workflow role, process and team are edited here; the app role
 * (permissions) stays in the list view, where it is granted per login.
 */
export const PeopleGrid: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { getToken } = useAuth();
  const { personnelList, personnelSource, reloadPersonnel, addPersonnel, updatePersonnel, deletePersonnel, teamsList } = useProcurement();
  const { processes, parts } = useMasterData();
  const { t } = useLanguage();
  const notify = useToast();

  const columns = useMemo<GridColumn<PersonnelMember>[]>(() => {
    const check = processChecks({ teamsList, parts, personnelList }, t);
    const processOptions = processes.map((p) => ({ value: p.code, label: p.name }));
    return [
      { key: 'employeeId', title: 'Employee no.', type: 'text', width: 110, required: true, upper: true, apiField: 'employee_no', get: (p) => p.employeeId },
      { key: 'name', title: 'Name', type: 'text', width: 170, required: true, get: (p) => p.name },
      { key: 'ssoId', title: 'Login name', type: 'text', width: 120, apiField: 'sso_id', get: (p) => p.ssoId ?? '' },
      { key: 'role', title: 'Workflow role', type: 'select', width: 110, required: true, options: PERSONNEL_ROLE_ORDER.map((r) => ({ value: r, label: t(`personnel.role.${r}`, personnelRoleLabel(r)) })), get: (p) => p.role },
      { key: 'processes', title: t('personnel.processes', 'Processes'), type: 'multiselect', width: 150, options: processOptions, get: (p) => processesOf(p), validate: check.processes },
      { key: 'process', title: t('personnel.currentProcess', 'Current process'), type: 'select', width: 90, options: processOptions, get: (p) => p.process, validate: check.process },
      { key: 'team', title: 'Team', type: 'select', width: 190, options: teamsList.map((t) => ({ value: t.name, label: t.name })), get: (p) => p.team },
      { key: 'email', title: 'E-mail', type: 'text', width: 190, get: (p) => p.email ?? '' },
      { key: 'phone', title: 'Phone', type: 'text', width: 110, get: (p) => p.phone ?? '' },
      { key: 'title', title: 'Title', type: 'text', width: 120, get: (p) => p.title ?? '' },
      { key: 'department', title: 'Department', type: 'text', width: 180, get: (p) => p.department ?? '' },
      { key: 'isActive', title: 'Active', type: 'checkbox', width: 70, apiField: 'is_active', get: (p) => p.isActive },
      { key: 'notes', title: 'Note', type: 'text', width: 160, get: (p) => p.notes ?? '' },
      { key: 'appRole', title: 'App role', type: 'text', width: 100, readOnly: true, get: (p) => (p.isSuperAdmin ? 'SUPER ADMIN' : p.appRole ?? '') },
    ];
  }, [processes, parts, personnelList, teamsList, t]);

  const onSave = useCallback(
    async ({ upserts, deletes }: GridChanges): Promise<GridSaveError[]> => {
      const people = upserts.map(({ draft }) => ({
        employeeId: text(draft.employeeId),
        name: text(draft.name),
        ssoId: text(draft.ssoId) || null,
        role: text(draft.role) as PersonnelRole,
        process: text(draft.process),
        processes: splitCodes(draft.processes),
        team: text(draft.team),
        email: text(draft.email),
        phone: text(draft.phone),
        title: text(draft.title),
        department: text(draft.department),
        isActive: draft.isActive === true,
        notes: text(draft.notes),
      }));
      const idOf = (employeeId: string) => personnelList.find((p) => p.employeeId === employeeId)?.id;
      const token = getToken();
      try {
        if (token && personnelSource === 'server') {
          const items = people.map((p) => toApi(p));
          if (items.length) await personnelApi.bulk(token, items, true);
          for (const no of deletes) await personnelApi.remove(token, no);
          await reloadPersonnel();
        } else {
          for (const p of people) {
            const id = idOf(p.employeeId);
            if (id) await updatePersonnel(id, p);
            else await addPersonnel(p);
          }
          for (const no of deletes) {
            const id = idOf(no);
            if (id) await deletePersonnel(id);
          }
        }
      } catch (err) {
        if (token) await reloadPersonnel().catch(() => undefined);
        const body = err instanceof ApiError ? err.body : null;
        if (body && Array.isArray(body.errors)) return body.errors as GridSaveError[];
        return [{ key: '', field: null, message: personnelErrorText(err, t) }];
      }
      notify(`Saved: ${upserts.length} people added or changed, ${deletes.length} removed`);
      return [];
    },
    [personnelList, personnelSource, getToken, reloadPersonnel, addPersonnel, updatePersonnel, deletePersonnel, notify, t],
  );

  return (
    <DataGrid
      label="people"
      columns={columns}
      rows={personnelList}
      rowKey={(p) => p.employeeId}
      keyColumn="employeeId"
      canEdit={canEdit}
      height={520}
      onSave={onSave}
      hint="Paste rows from a spreadsheet (Employee no., Name, Login name, Workflow role, Processes, Current process, Team, E-mail, Phone, Title, Department, Active, Note). App roles (permissions) are granted in the list view."
    />
  );
};
