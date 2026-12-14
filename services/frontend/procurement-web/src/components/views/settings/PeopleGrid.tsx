import React, { useCallback, useMemo } from 'react';
import { DataGrid } from '../../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import { useAuth } from '../../../context/AuthContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useToast } from '../../common/Toast';
import { ApiError, personnelApi, type ApiPersonInput } from '../../../services/procurementApi';
import type { PersonnelMember, PersonnelRole } from '../../../types';

const ROLES: PersonnelRole[] = ['ENGINEER', 'LEC', 'LEADER'];
const text = (v: unknown) => String(v ?? '').trim();

/**
 * People in the Excel-like grid. Workflow role, process and team are edited here; the app role
 * (permissions) stays in the list view, where it is granted per login.
 */
export const PeopleGrid: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { getToken } = useAuth();
  const { personnelList, personnelSource, reloadPersonnel, addPersonnel, updatePersonnel, deletePersonnel, teamsList } = useProcurement();
  const { processes } = useMasterData();
  const notify = useToast();

  const columns = useMemo<GridColumn<PersonnelMember>[]>(
    () => [
      { key: 'employeeId', title: 'Employee no.', type: 'text', width: 110, required: true, upper: true, apiField: 'employee_no', get: (p) => p.employeeId },
      { key: 'name', title: 'Name', type: 'text', width: 170, required: true, get: (p) => p.name },
      { key: 'ssoId', title: 'Login name', type: 'text', width: 120, apiField: 'sso_id', get: (p) => p.ssoId ?? '' },
      { key: 'role', title: 'Workflow role', type: 'select', width: 110, required: true, options: ROLES.map((r) => ({ value: r, label: r })), get: (p) => p.role },
      { key: 'process', title: 'Process', type: 'select', width: 80, options: processes.map((p) => ({ value: p.code, label: p.name })), get: (p) => p.process },
      { key: 'team', title: 'Team', type: 'select', width: 190, options: teamsList.map((t) => ({ value: t.name, label: t.name })), get: (p) => p.team },
      { key: 'email', title: 'E-mail', type: 'text', width: 190, get: (p) => p.email ?? '' },
      { key: 'phone', title: 'Phone', type: 'text', width: 110, get: (p) => p.phone ?? '' },
      { key: 'title', title: 'Title', type: 'text', width: 120, get: (p) => p.title ?? '' },
      { key: 'department', title: 'Department', type: 'text', width: 180, get: (p) => p.department ?? '' },
      { key: 'isActive', title: 'Active', type: 'checkbox', width: 70, apiField: 'is_active', get: (p) => p.isActive },
      { key: 'notes', title: 'Note', type: 'text', width: 160, get: (p) => p.notes ?? '' },
      { key: 'appRole', title: 'App role', type: 'text', width: 100, readOnly: true, get: (p) => (p.isSuperAdmin ? 'SUPER ADMIN' : p.appRole ?? '') },
    ],
    [processes, teamsList],
  );

  const onSave = useCallback(
    async ({ upserts, deletes }: GridChanges): Promise<GridSaveError[]> => {
      const people = upserts.map(({ draft }) => ({
        employeeId: text(draft.employeeId),
        name: text(draft.name),
        ssoId: text(draft.ssoId) || null,
        role: text(draft.role) as PersonnelRole,
        process: text(draft.process),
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
          const items: ApiPersonInput[] = people.map((p) => ({
            employee_no: p.employeeId,
            name: p.name,
            sso_id: p.ssoId,
            role: p.role,
            process: p.process,
            team: p.team,
            email: p.email,
            phone: p.phone,
            title: p.title,
            department: p.department,
            is_active: p.isActive,
            notes: p.notes,
          }));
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
        return [{ key: '', field: null, message: err instanceof ApiError ? `${err.detail} (${err.code})` : String(err) }];
      }
      notify(`Saved: ${upserts.length} people added or changed, ${deletes.length} removed`);
      return [];
    },
    [personnelList, personnelSource, getToken, reloadPersonnel, addPersonnel, updatePersonnel, deletePersonnel, notify],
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
      hint="Paste rows from a spreadsheet (Employee no., Name, Login name, Workflow role, Process, Team, E-mail, Phone, Title, Department, Active, Note). App roles (permissions) are granted in the list view."
    />
  );
};
