import React, { useCallback, useMemo } from 'react';
import { DataGrid } from '../../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import { useMasterData } from '../../../context/MasterDataContext';
import { useToast } from '../../common/Toast';
import { emNoToApi } from '../../../services/masterApi';
import type { EmNoRecord, EquipmentStatus } from '../../../types/equipment';
import { EM_NO_PATTERN } from '../../../utils/masterData';
import { lineFromEmNo } from '../../../utils/emNoRule';

const STATUSES: EquipmentStatus[] = ['ACTIVE', 'MAINTENANCE_REQUIRED', 'DOWN_ALERT', 'STANDBY'];
const text = (v: unknown) => String(v ?? '').trim();

/**
 * EM Nos in the Excel-like grid: equipment by line and process, then Machine > Unit > Assembly >
 * Element. Large lists (over 500 rows) are drawn as you scroll.
 */
export const EmNosGrid: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { master, lines, processes, emIndex, saveBatch } = useMasterData();
  const notify = useToast();

  const columns = useMemo<GridColumn<EmNoRecord>[]>(
    () => [
      {
        key: 'emNo',
        title: 'EM No',
        type: 'text',
        width: 140,
        required: true,
        upper: true,
        apiField: 'em_no',
        get: (r) => r.emNo,
        validate: (v, d) => {
          const em = text(v);
          if (!EM_NO_PATTERN.test(em)) return 'EM No: 14 letters or digits.';
          const byRule = lineFromEmNo(em);
          return byRule && d.line && byRule !== d.line ? `By its line code this EM No is on ${byRule}.` : null;
        },
      },
      { key: 'line', title: 'Line', type: 'select', width: 110, required: true, options: lines.map((l) => ({ value: l.id, label: l.id })), get: (r) => r.line },
      {
        key: 'process',
        title: 'Process',
        type: 'select',
        width: 80,
        required: true,
        options: processes.map((p) => ({ value: p.code, label: p.name })),
        get: (r) => r.process,
        validate: (v, d) => {
          const l = lines.find((x) => x.id === d.line);
          return l && v && !l.processes.includes(text(v)) ? `${l.id} does not run ${text(v)}.` : null;
        },
      },
      { key: 'machine', title: 'Machine', type: 'text', width: 140, required: true, get: (r) => r.machine },
      { key: 'unit', title: 'Unit', type: 'text', width: 120, get: (r) => r.unit },
      { key: 'assembly', title: 'Assembly', type: 'text', width: 150, get: (r) => r.assembly },
      { key: 'element', title: 'Element', type: 'text', width: 180, get: (r) => r.element },
      { key: 'maker', title: 'Maker', type: 'text', width: 100, get: (r) => r.maker ?? '' },
      { key: 'modelProduct', title: 'Model', type: 'text', width: 140, apiField: 'model_product', get: (r) => r.modelProduct },
      { key: 'status', title: 'Status', type: 'select', width: 120, options: STATUSES.map((s) => ({ value: s, label: s })), get: (r) => r.status },
      { key: 'notes', title: 'Note', type: 'text', width: 180, get: (r) => r.notes ?? '' },
    ],
    [lines, processes],
  );

  const onSave = useCallback(
    async ({ upserts, deletes }: GridChanges): Promise<GridSaveError[]> => {
      const rows = upserts.map(({ draft }) => {
        const emNo = text(draft.emNo);
        const old = emIndex.get(emNo);
        const line = lines.find((l) => l.id === draft.line);
        return emNoToApi({
          ...(old ?? { factory: 'FA - Plant One', factoryId: line?.factoryId || 'FA', lineHex: '', criticality: 'STANDARD' }),
          emNo,
          line: text(draft.line),
          process: text(draft.process),
          machine: text(draft.machine),
          unit: text(draft.unit),
          assembly: text(draft.assembly),
          element: text(draft.element),
          maker: text(draft.maker) || undefined,
          modelProduct: text(draft.modelProduct),
          status: (text(draft.status) || 'ACTIVE') as EquipmentStatus,
          notes: text(draft.notes) || undefined,
        });
      });
      const problems = await saveBatch('em-nos', rows, deletes);
      if (problems.length === 0) notify(`Saved: ${upserts.length} EM No(s) added or changed, ${deletes.length} deleted`);
      return problems;
    },
    [emIndex, lines, saveBatch, notify],
  );

  return (
    <DataGrid
      label="em-nos"
      columns={columns}
      rows={master.emNos}
      rowKey={(r) => r.emNo}
      keyColumn="emNo"
      canEdit={canEdit}
      height={520}
      onSave={onSave}
      hint="Paste rows from Excel (EM No, Line, Process, Machine, Unit, Assembly, Element, Maker, Model, Status, Note). Line and process accept codes or names; the line must run the process."
    />
  );
};
