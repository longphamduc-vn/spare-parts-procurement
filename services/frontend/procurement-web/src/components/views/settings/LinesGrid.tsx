import React, { useCallback, useMemo } from 'react';
import { DataGrid } from '../../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import { useMasterData } from '../../../context/MasterDataContext';
import { useToast } from '../../common/Toast';
import { lineToApi } from '../../../services/masterApi';
import type { LineConfig } from '../../../types/masterData';

const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** Lines in the Excel-like grid. Processes: pick several in the cell, or paste "PA; PB". */
export const LinesGrid: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { lines, processes, usage, master, saveBatch } = useMasterData();
  const notify = useToast();

  const columns = useMemo<GridColumn<LineConfig>[]>(
    () => [
      { key: 'id', title: 'Line', type: 'text', width: 120, required: true, get: (l) => l.id },
      { key: 'factoryId', title: 'Factory', type: 'text', width: 80, upper: true, apiField: 'factory_id', get: (l) => l.factoryId },
      { key: 'floor', title: 'Floor', type: 'text', width: 70, get: (l) => l.floor ?? '' },
      {
        key: 'processes',
        title: 'Processes',
        type: 'multiselect',
        width: 220,
        required: true,
        options: processes.map((p) => ({ value: p.code, label: p.name })),
        get: (l) => l.processes,
      },
      { key: 'active', title: 'Active', type: 'checkbox', width: 70, get: (l) => l.active },
      { key: 'note', title: 'Note', type: 'text', width: 220, get: (l) => l.note ?? '' },
      {
        key: 'usedBy',
        title: 'Used by',
        type: 'text',
        width: 200,
        readOnly: true,
        get: (l) => {
          const u = usage.line.get(l.id);
          const teams = master.teams.filter((t) => t.assignedLines.includes(l.id)).map((t) => t.code || t.id);
          return u ? `${teams.join(', ') || '0 teams'} · ${u.emNos} EM No` : '';
        },
      },
    ],
    [processes, usage, master.teams],
  );

  const onSave = useCallback(
    async ({ upserts, deletes }: GridChanges): Promise<GridSaveError[]> => {
      const rows = upserts.map(({ draft }) =>
        lineToApi({
          id: String(draft.id).trim(),
          factoryId: String(draft.factoryId ?? ''),
          floor: String(draft.floor ?? '') || undefined,
          processes: list(draft.processes),
          active: draft.active === true,
          note: String(draft.note ?? '') || undefined,
        }),
      );
      const problems = await saveBatch('lines', rows, deletes);
      if (problems.length === 0) notify(`Saved: ${upserts.length} line(s) added or changed, ${deletes.length} deleted`);
      return problems;
    },
    [saveBatch, notify],
  );

  return (
    <DataGrid
      label="lines"
      columns={columns}
      rows={lines}
      rowKey={(l) => l.id}
      keyColumn="id"
      canEdit={canEdit}
      onSave={onSave}
      hint="Paste rows from Excel (Line, Factory, Floor, Processes, Active, Note). Processes: codes or names separated by ; or , (e.g. PA; PB). A line used by teams or EM Nos cannot be deleted: make it inactive instead."
    />
  );
};
