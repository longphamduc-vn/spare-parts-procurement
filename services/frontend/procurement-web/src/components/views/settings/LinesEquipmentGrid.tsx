import React, { useCallback, useMemo } from 'react';
import { DataGrid } from '../../grid/DataGrid';
import type { GridChanges, GridColumn, GridSaveError } from '../../grid/types';
import { useMasterData } from '../../../context/MasterDataContext';
import { useToast } from '../../common/Toast';
import { emNoToApi, lineToApi } from '../../../services/masterApi';
import type { EquipmentStatus } from '../../../types/equipment';
import { EM_NO_PATTERN } from '../../../utils/masterData';
import { lineFromEmNo } from '../../../utils/emNoRule';

type RowKind = 'LINE' | 'EM_NO';

interface LineEquipmentRow {
  kind: RowKind;
  /** Line ID (for LINE) or EM No (for EM_NO). */
  code: string;
  /** Empty for LINE; parent Line ID for EM_NO. */
  line: string;
  /** Multiple processes for LINE; 1 process for EM_NO. */
  processes: string[];
  factoryId: string;
  floor: string;
  machine: string;
  unit: string;
  assembly: string;
  element: string;
  maker: string;
  modelProduct: string;
  status: string;
  note: string;
}

const STATUSES = ['ACTIVE', 'INACTIVE', 'MAINTENANCE_REQUIRED', 'DOWN_ALERT', 'STANDBY'];
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const text = (v: unknown) => String(v ?? '').trim();

/**
 * Unified Excel-like spreadsheet for Lines & Equipment (Line › EM No).
 * Each Line is immediately followed by the EM Nos on that Line.
 * Changes are saved in dependency order (lines -> em-nos; deletes in reverse).
 */
export const LinesEquipmentGrid: React.FC<{ canEditLines: boolean; canEditEmNo: boolean }> = ({
  canEditLines,
  canEditEmNo,
}) => {
  const { master, lines, processes, emIndex, usage, saveBatch } = useMasterData();
  const notify = useToast();
  const canEdit = canEditLines || canEditEmNo;

  const rows = useMemo<LineEquipmentRow[]>(() => {
    const out: LineEquipmentRow[] = [];
    const seenLineIds = new Set<string>();

    for (const l of lines) {
      seenLineIds.add(l.id);
      out.push({
        kind: 'LINE',
        code: l.id,
        line: '',
        processes: l.processes,
        factoryId: l.factoryId,
        floor: l.floor ?? '',
        machine: '',
        unit: '',
        assembly: '',
        element: '',
        maker: '',
        modelProduct: '',
        status: l.active ? 'ACTIVE' : 'INACTIVE',
        note: l.note ?? '',
      });

      for (const e of master.emNos.filter((x) => x.line === l.id)) {
        out.push({
          kind: 'EM_NO',
          code: e.emNo,
          line: e.line,
          processes: e.process ? [e.process] : [],
          factoryId: e.factoryId,
          floor: '',
          machine: e.machine,
          unit: e.unit,
          assembly: e.assembly,
          element: e.element,
          maker: e.maker ?? '',
          modelProduct: e.modelProduct,
          status: e.status,
          note: e.notes ?? '',
        });
      }
    }

    // Any EM Nos whose line is not in the lines list
    for (const e of master.emNos.filter((x) => !seenLineIds.has(x.line))) {
      out.push({
        kind: 'EM_NO',
        code: e.emNo,
        line: e.line,
        processes: e.process ? [e.process] : [],
        factoryId: e.factoryId,
        floor: '',
        machine: e.machine,
        unit: e.unit,
        assembly: e.assembly,
        element: e.element,
        maker: e.maker ?? '',
        modelProduct: e.modelProduct,
        status: e.status,
        note: e.notes ?? '',
      });
    }

    return out;
  }, [lines, master.emNos]);

  const columns = useMemo<GridColumn<LineEquipmentRow>[]>(
    () => [
      {
        key: 'kind',
        title: 'Type',
        type: 'select',
        width: 85,
        required: true,
        options: [
          { value: 'LINE', label: 'LINE' },
          { value: 'EM_NO', label: 'EM_NO' },
        ],
        get: (r) => r.kind,
      },
      {
        key: 'code',
        title: 'Line / EM No',
        type: 'text',
        width: 150,
        required: true,
        get: (r) => r.code,
        validate: (v, d) => {
          const val = text(v);
          if (d.kind === 'EM_NO') {
            const em = val.toUpperCase();
            if (!EM_NO_PATTERN.test(em)) return 'EM No: 14 letters or digits.';
            const byRule = lineFromEmNo(em);
            const lineVal = text(d.line);
            if (byRule && lineVal && byRule !== lineVal) return `By its line code this EM No is on ${byRule}.`;
          }
          return null;
        },
      },
      {
        key: 'line',
        title: 'Parent Line',
        type: 'text',
        width: 115,
        get: (r) => r.line,
        validate: (v, d) => {
          const val = text(v);
          if (d.kind === 'LINE' && val) return 'LINE rows should not have a parent line.';
          if (d.kind === 'EM_NO' && !val) return 'EM_NO requires a Parent Line.';
          return null;
        },
      },
      {
        key: 'processes',
        title: 'Process(es)',
        type: 'multiselect',
        width: 170,
        required: true,
        options: processes.map((p) => ({ value: p.code, label: p.name })),
        get: (r) => r.processes,
        validate: (v, d) => {
          const procs = list(v);
          if (d.kind === 'EM_NO' && procs.length !== 1) return 'EM_NO must have exactly 1 process.';
          return null;
        },
      },
      { key: 'factoryId', title: 'Factory', type: 'text', width: 80, upper: true, get: (r) => r.factoryId },
      { key: 'floor', title: 'Floor (Line)', type: 'text', width: 85, get: (r) => r.floor },
      {
        key: 'machine',
        title: 'Machine',
        type: 'text',
        width: 140,
        get: (r) => r.machine,
        validate: (v, d) => (d.kind === 'EM_NO' && !text(v) ? 'Machine is required for EM_NO.' : null),
      },
      { key: 'unit', title: 'Unit', type: 'text', width: 115, get: (r) => r.unit },
      { key: 'assembly', title: 'Assembly', type: 'text', width: 140, get: (r) => r.assembly },
      { key: 'element', title: 'Element', type: 'text', width: 165, get: (r) => r.element },
      { key: 'maker', title: 'Maker', type: 'text', width: 100, get: (r) => r.maker },
      { key: 'modelProduct', title: 'Model', type: 'text', width: 130, get: (r) => r.modelProduct },
      {
        key: 'status',
        title: 'Status',
        type: 'select',
        width: 125,
        options: STATUSES.map((s) => ({ value: s, label: s })),
        get: (r) => r.status,
      },
      { key: 'note', title: 'Note', type: 'text', width: 165, get: (r) => r.note },
    ],
    [processes],
  );

  const onSave = useCallback(
    async ({ upserts, deletes }: GridChanges): Promise<GridSaveError[]> => {
      const storedByCode = new Map(rows.map((r) => [r.code, r]));
      const errors: GridSaveError[] = [];

      const deleteLineIds: string[] = [];
      const deleteEmNos: string[] = [];

      for (const code of deletes) {
        const old = storedByCode.get(code);
        if (!old) continue;
        if (old.kind === 'LINE') {
          if (!canEditLines) {
            errors.push({ key: code, field: null, message: 'Only LEC or Admin can delete lines.' });
            continue;
          }
          const u = usage.line.get(old.code);
          if (u && u.teams > 0) {
            errors.push({
              key: code,
              field: null,
              message: `Line ${old.code} is used by ${u.teams} team(s): remove from teams first or set INACTIVE.`,
            });
            continue;
          }
          deleteLineIds.push(old.code);
        } else {
          if (!canEditEmNo) {
            errors.push({ key: code, field: null, message: 'You do not have permission to delete EM Nos.' });
            continue;
          }
          deleteEmNos.push(old.code);
        }
      }
      if (errors.length) return errors;

      // Track line -> processes (existing + upserted, minus deleted)
      const lineProcs = new Map<string, string[]>();
      const lineFactory = new Map<string, string>();
      for (const l of lines) {
        if (deleteLineIds.includes(l.id)) continue;
        lineProcs.set(l.id, l.processes);
        lineFactory.set(l.id, l.factoryId);
      }

      const lineUpserts: ReturnType<typeof lineToApi>[] = [];
      const emNoUpserts: ReturnType<typeof emNoToApi>[] = [];

      // 1. Lines
      for (const { draft } of upserts) {
        if (draft.kind !== 'LINE') continue;
        const id = text(draft.code);
        if (!canEditLines) {
          errors.push({ key: id, field: null, message: 'Only LEC or Admin can add or edit lines.' });
          continue;
        }
        const procs = list(draft.processes);
        const factoryId = text(draft.factoryId).toUpperCase();
        lineProcs.set(id, procs);
        lineFactory.set(id, factoryId);
        lineUpserts.push(
          lineToApi({
            id,
            factoryId,
            floor: text(draft.floor) || undefined,
            processes: procs,
            active: text(draft.status) !== 'INACTIVE',
            note: text(draft.note) || undefined,
          }),
        );
      }

      // 2. EM Nos
      for (const { draft } of upserts) {
        if (draft.kind !== 'EM_NO') continue;
        const emNo = text(draft.code).toUpperCase();
        if (!canEditEmNo) {
          errors.push({ key: emNo, field: null, message: 'You do not have permission to add or edit EM Nos.' });
          continue;
        }
        const lineId = text(draft.line);
        const proc = list(draft.processes)[0] ?? '';
        const allowedProcs = lineProcs.get(lineId);
        if (!allowedProcs) {
          errors.push({ key: emNo, field: 'line', message: `Unknown parent line "${lineId}".` });
          continue;
        }
        if (proc && !allowedProcs.includes(proc)) {
          errors.push({ key: emNo, field: 'processes', message: `${lineId} does not run ${proc}.` });
          continue;
        }
        const old = emIndex.get(emNo);
        const statusRaw = text(draft.status);
        const status = (statusRaw && statusRaw !== 'INACTIVE' ? statusRaw : 'ACTIVE') as EquipmentStatus;
        emNoUpserts.push(
          emNoToApi({
            ...(old ?? {
              factory: 'FA - Plant One',
              factoryId: text(draft.factoryId).toUpperCase() || lineFactory.get(lineId) || 'FA',
              lineHex: '',
              criticality: 'STANDARD',
            }),
            emNo,
            line: lineId,
            process: proc,
            machine: text(draft.machine),
            unit: text(draft.unit),
            assembly: text(draft.assembly),
            element: text(draft.element),
            maker: text(draft.maker) || undefined,
            modelProduct: text(draft.modelProduct),
            status,
            notes: text(draft.note) || undefined,
          }),
        );
      }

      if (errors.length) return errors;

      // Upserts: lines -> em-nos
      if (lineUpserts.length) {
        const errs = await saveBatch('lines', lineUpserts, []);
        if (errs.length) return errs;
      }
      if (emNoUpserts.length) {
        const errs = await saveBatch('em-nos', emNoUpserts, []);
        if (errs.length) return errs;
      }

      // Deletes: em-nos -> lines
      if (deleteEmNos.length) {
        const errs = await saveBatch('em-nos', [], deleteEmNos);
        if (errs.length) return errs;
      }
      if (deleteLineIds.length) {
        const errs = await saveBatch('lines', [], deleteLineIds);
        if (errs.length) return errs;
      }

      notify(`Saved: ${upserts.length} added or changed, ${deletes.length} deleted`);
      return [];
    },
    [rows, lines, emIndex, usage, canEditLines, canEditEmNo, saveBatch, notify],
  );

  return (
    <DataGrid
      label="lines-and-equipment"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.code}
      keyColumn="code"
      canEdit={canEdit}
      height={520}
      onSave={onSave}
      hint="Unified Lines & Equipment spreadsheet (Type: LINE / EM_NO). Edit cells directly or paste rows from Excel; new Lines and their EM Nos can be saved together."
    />
  );
};
