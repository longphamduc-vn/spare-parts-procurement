import React, { useCallback, useMemo } from 'react';
import { DataGrid } from '../../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import { useMasterData } from '../../../context/MasterDataContext';
import { useToast } from '../../common/Toast';
import { processToApi } from '../../../services/masterApi';
import type { ProcessConfig } from '../../../types/masterData';

/** Processes in the Excel-like grid: type or paste rows, then save them all at once. */
export const ProcessesGrid: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { processes, usage, saveBatch } = useMasterData();
  const notify = useToast();

  const columns = useMemo<GridColumn<ProcessConfig>[]>(
    () => [
      {
        key: 'code',
        title: 'Code',
        type: 'text',
        width: 90,
        required: true,
        upper: true,
        get: (p) => p.code,
        validate: (v) => (/^[A-Z0-9_-]{1,10}$/.test(String(v)) ? null : 'Code: 1-10 capital letters, digits, - or _.'),
      },
      { key: 'name', title: 'Name', type: 'text', width: 220, required: true, get: (p) => p.name },
      { key: 'sortOrder', title: 'Order', type: 'number', width: 70, apiField: 'sort_order', get: (p) => p.sortOrder },
      { key: 'active', title: 'Active', type: 'checkbox', width: 70, get: (p) => p.active },
      { key: 'note', title: 'Note', type: 'text', width: 260, get: (p) => p.note ?? '' },
      {
        key: 'usedBy',
        title: 'Used by',
        type: 'text',
        width: 200,
        readOnly: true,
        get: (p) => {
          const u = usage.process.get(p.code);
          return u ? `${u.lines} lines · ${u.teams} teams · ${u.emNos} EM No` : '';
        },
      },
    ],
    [usage],
  );

  const onSave = useCallback(
    async ({ upserts, deletes }: GridChanges): Promise<GridSaveError[]> => {
      const rows = upserts.map(({ draft }) =>
        processToApi({
          code: String(draft.code),
          name: String(draft.name),
          sortOrder: typeof draft.sortOrder === 'number' ? draft.sortOrder : 0,
          active: draft.active === true,
          note: String(draft.note ?? '') || undefined,
        }),
      );
      const problems = await saveBatch('processes', rows, deletes);
      if (problems.length === 0) notify(`Saved: ${upserts.length} process(es) added or changed, ${deletes.length} deleted`);
      return problems;
    },
    [saveBatch, notify],
  );

  return (
    <DataGrid
      label="processes"
      columns={columns}
      rows={processes}
      rowKey={(p) => p.code}
      keyColumn="code"
      canEdit={canEdit}
      onSave={onSave}
      hint="Paste rows from Excel (Code, Name, Order, Active, Note) into any cell. A process in use cannot be deleted: make it inactive instead."
    />
  );
};
