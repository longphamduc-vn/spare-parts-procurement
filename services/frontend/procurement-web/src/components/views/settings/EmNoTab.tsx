import React, { useMemo, useState } from 'react';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { useMasterData } from '../../../context/MasterDataContext';
import { useToast } from '../../common/Toast';
import { useConfirm } from '../../common/Confirm';
import { DataTable, Column } from '../../common/DataTable';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import type { EmNoRecord, EquipmentStatus } from '../../../types/equipment';
import { EM_NO_COLUMNS, normalizeEmNo, previewEmNoImport, validateEmNo } from '../../../utils/masterData';
import { downloadCsv, parseDelimited } from '../../../utils/csv';
import { FieldError, ViewSwitch, useMasterView } from './masterUi';
import { EmNosGrid } from './EmNosGrid';
import { EmNoRulePanel } from './EmNoRulePanel';
import { decodeEmNo } from '../../../utils/emNoRule';

const STATUSES: EquipmentStatus[] = ['ACTIVE', 'MAINTENANCE_REQUIRED', 'DOWN_ALERT', 'STANDBY'];

type Draft = Omit<EmNoRecord, 'id'> & { id?: string };

const newDraft = (line = '', process = ''): Draft => ({
  emNo: '',
  factory: 'FA - Plant One',
  factoryId: 'FA',
  line,
  lineHex: '',
  modelProduct: '',
  process,
  machine: '',
  unit: '',
  assembly: '',
  element: '',
  status: 'ACTIVE',
  criticality: 'STANDARD',
});

/**
 * EM No master: equipment numbers only (no EBOM). Each EM No sits on one line
 * and one process from Settings, so purchase lines can be checked against it.
 */
export const EmNoTab: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { master, lines, processes, emIndex, integrity, saveEmNos, removeEmNos } = useMasterData();
  const [view, setView] = useMasterView();
  const notify = useToast();
  const confirm = useConfirm();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const issuesByEm = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const i of integrity) if (i.area === 'EM_NO') m.set(i.ref, [...(m.get(i.ref) ?? []), i.message]);
    return m;
  }, [integrity]);
  const machines = useMemo(() => [...new Set(master.emNos.map((r) => r.machine))].sort(), [master.emNos]);
  // Values already used, offered while typing so the same unit / maker is not spelled two ways.
  const usedValues = (pick: (r: (typeof master.emNos)[number]) => string | undefined) =>
    [...new Set(master.emNos.map(pick).filter((v): v is string => !!v && !!v.trim()))].sort();
  const units = useMemo(() => usedValues((r) => r.unit), [master.emNos]); // eslint-disable-line react-hooks/exhaustive-deps
  const makers = useMemo(() => usedValues((r) => r.maker), [master.emNos]); // eslint-disable-line react-hooks/exhaustive-deps

  const columns: Column<EmNoRecord>[] = [
    { key: 'emNo', header: 'EM No', value: (r) => r.emNo, className: 'font-mono font-bold whitespace-nowrap' },
    { key: 'line', header: 'Line', value: (r) => r.line, filterable: true, className: 'whitespace-nowrap' },
    { key: 'process', header: 'Process', value: (r) => r.process, filterable: true, className: 'font-mono' },
    { key: 'machine', header: 'Machine', value: (r) => r.machine, filterable: true },
    { key: 'unit', header: 'Unit', value: (r) => r.unit },
    { key: 'assembly', header: 'Assembly', value: (r) => r.assembly },
    { key: 'element', header: 'Element', value: (r) => r.element, className: 'max-w-[220px] truncate' },
    { key: 'status', header: 'Status', value: (r) => r.status, filterable: true, className: 'whitespace-nowrap' },
    {
      key: 'links',
      header: 'Links',
      value: (r) => (issuesByEm.has(normalizeEmNo(r.emNo)) ? 'Broken' : 'OK'),
      filterable: true,
      render: (r) => {
        const issues = issuesByEm.get(normalizeEmNo(r.emNo));
        return issues ? (
          <span className="text-[10px] font-bold text-rose-600" title={issues.join(' | ')}>
            Broken
          </span>
        ) : (
          <span className="text-[10px] text-emerald-700 dark:text-emerald-400">OK</span>
        );
      },
    },
  ];

  const errors = draft ? validateEmNo(draft, master, emIndex, draft.id) : [];
  const line = draft ? lines.find((l) => l.id === draft.line) : undefined;
  const processOptions = processes.filter((p) => (line ? line.processes.includes(p.code) : p.active) || p.code === draft?.process);
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const exportCsv = () => {
    const rows = master.emNos.filter((r) => !selected.size || selected.has(r.id));
    downloadCsv(`em-no-${new Date().toISOString().slice(0, 10)}.csv`, [
      [...EM_NO_COLUMNS],
      ...rows.map((r) => [r.emNo, r.line, r.process, r.machine, r.unit, r.assembly, r.element, r.maker ?? '', r.status, r.notes ?? '']),
    ]);
  };

  return (
    <div className="space-y-3">
      <EmNoRulePanel canEdit={canEdit} />
      <ViewSwitch view={view} onChange={setView} />
      {view === 'grid' ? (
        <EmNosGrid canEdit={canEdit} />
      ) : (
      <DataTable
        rows={master.emNos}
        columns={columns}
        rowKey={(r) => r.id}
        ariaLabel="EM Nos"
        searchPlaceholder="EM No, machine, unit, assembly…"
        onRowClick={(r) => setDraft({ ...r })}
        selection={canEdit ? { selected, onChange: setSelected } : undefined}
        toolbar={
          <>
            <button type="button" className={buttonClass.secondary} onClick={exportCsv}>
              <Download className="w-3.5 h-3.5" /> Export{selected.size ? ` ${selected.size}` : ''}
            </button>
            {canEdit && (
              <>
                <button
                  type="button"
                  className={buttonClass.danger}
                  disabled={!selected.size}
                  onClick={async () => {
                    if (!(await confirm({ title: `Delete ${selected.size} EM Nos?`, danger: true, confirmLabel: 'Delete' }))) return;
                    removeEmNos([...selected]);
                    notify(`Deleted ${selected.size} EM Nos`);
                    setSelected(new Set());
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
                <button type="button" className={buttonClass.secondary} onClick={() => setImportOpen(true)}>
                  <Upload className="w-3.5 h-3.5" /> Import Excel
                </button>
                <button type="button" className={buttonClass.primary} onClick={() => setDraft(newDraft(lines.find((l) => l.active)?.id))}>
                  <Plus className="w-3.5 h-3.5" /> New EM No
                </button>
              </>
            )}
          </>
        }
      />
      )}

      {draft && (
        <Drawer
          open
          onClose={() => setDraft(null)}
          title={draft.id ? draft.emNo : 'New EM No'}
          subtitle="Line and process come from Settings › Lines and Processes."
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" className={buttonClass.secondary} onClick={() => setDraft(null)}>
                {canEdit ? 'Cancel' : 'Close'}
              </button>
              {canEdit && (
                <button
                  type="button"
                  className={buttonClass.primary}
                  disabled={errors.length > 0}
                  onClick={() => {
                    saveEmNos([{ ...draft, emNo: normalizeEmNo(draft.emNo) }]);
                    notify(`Saved EM No ${normalizeEmNo(draft.emNo)}`);
                    setDraft(null);
                  }}
                >
                  Save
                </button>
              )}
            </div>
          }
        >
          <div className="space-y-3 text-xs">
            <div>
              <label className={labelClass} htmlFor="em-code">EM No (14 chars) *</label>
              <input
                id="em-code"
                value={draft.emNo}
                disabled={!canEdit}
                onChange={(e) => {
                  const emNo = e.target.value.toUpperCase();
                  // The line is part of the EM No (characters 7-8): fill it in when the code follows the rule.
                  const parts = decodeEmNo(emNo);
                  const ruleLine = parts && lines.find((l) => l.id === parts.line);
                  if (parts && ruleLine) {
                    set({ emNo, line: ruleLine.id, lineHex: parts.lineHex, process: ruleLine.processes.includes(draft.process) ? draft.process : ruleLine.processes[0] ?? '' });
                  } else set({ emNo });
                }}
                maxLength={14}
                className={`${inputClass} font-mono`}
              />
              {(() => {
                const parts = decodeEmNo(draft.emNo);
                return parts ? (
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Line code <b className="font-mono">{parts.lineCode}</b> → {parts.line} · group <span className="font-mono">{parts.group}</span> · machine code{' '}
                    <span className="font-mono">{parts.machineCode}</span>
                  </p>
                ) : null;
              })()}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelClass} htmlFor="em-line">Line *</label>
                <select
                  id="em-line"
                  value={draft.line}
                  disabled={!canEdit}
                  onChange={(e) => {
                    const next = lines.find((l) => l.id === e.target.value);
                    set({ line: e.target.value, process: next && !next.processes.includes(draft.process) ? next.processes[0] ?? '' : draft.process });
                  }}
                  className={inputClass}
                >
                  <option value="">Choose…</option>
                  {lines
                    .filter((l) => l.active || l.id === draft.line)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.id}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="em-process">Process *</label>
                <select id="em-process" value={draft.process} disabled={!canEdit} onChange={(e) => set({ process: e.target.value })} className={inputClass}>
                  <option value="">Choose…</option>
                  {processOptions.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} – {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="em-machine">Machine *</label>
                <input id="em-machine" list="em-machines" value={draft.machine} disabled={!canEdit} onChange={(e) => set({ machine: e.target.value.toUpperCase() })} className={inputClass} />
                <datalist id="em-machines">
                  {machines.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className={labelClass} htmlFor="em-unit">Unit</label>
                <input id="em-unit" list="em-units" value={draft.unit} disabled={!canEdit} onChange={(e) => set({ unit: e.target.value.toUpperCase() })} className={inputClass} />
                <datalist id="em-units">
                  {units.map((u) => <option key={u} value={u} />)}
                </datalist>
              </div>
              <div>
                <label className={labelClass} htmlFor="em-assembly">Assembly</label>
                <input id="em-assembly" value={draft.assembly} disabled={!canEdit} onChange={(e) => set({ assembly: e.target.value.toUpperCase() })} className={inputClass} />
              </div>
              <div>
                <label className={labelClass} htmlFor="em-maker">Maker</label>
                <input id="em-maker" list="em-makers" value={draft.maker ?? ''} disabled={!canEdit} onChange={(e) => set({ maker: e.target.value || undefined })} className={inputClass} />
                <datalist id="em-makers">
                  {makers.map((m) => <option key={m} value={m} />)}
                </datalist>
              </div>
              <div className="col-span-2">
                <label className={labelClass} htmlFor="em-element">Element</label>
                <input id="em-element" value={draft.element} disabled={!canEdit} onChange={(e) => set({ element: e.target.value })} className={inputClass} />
              </div>
              <div>
                <label className={labelClass} htmlFor="em-status">Status</label>
                <select id="em-status" value={draft.status} disabled={!canEdit} onChange={(e) => set({ status: e.target.value as EquipmentStatus })} className={inputClass}>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className={labelClass} htmlFor="em-note">Note</label>
              <textarea id="em-note" rows={2} value={draft.notes ?? ''} disabled={!canEdit} onChange={(e) => set({ notes: e.target.value || undefined })} className={inputClass} />
            </div>
            <FieldError errors={canEdit ? errors : []} />
          </div>
        </Drawer>
      )}

      {importOpen && <EmNoImportDrawer onClose={() => setImportOpen(false)} />}
    </div>
  );
};

const EmNoImportDrawer: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { master, emIndex, saveEmNos } = useMasterData();
  const notify = useToast();
  const [text, setText] = useState('');
  const preview = useMemo(() => (text.trim() ? previewEmNoImport(parseDelimited(text), master, emIndex) : null), [text, master, emIndex]);
  const ok = preview?.rows.filter((r) => !r.errors.length) ?? [];
  const bad = preview?.rows.filter((r) => r.errors.length) ?? [];

  const readFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => setText(String(reader.result ?? ''));
    reader.readAsText(file);
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title="Import EM Nos"
      subtitle="Paste from Excel (with the header row) or load a CSV. Existing EM Nos are updated."
      width="max-w-3xl"
      footer={
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={buttonClass.secondary}
            onClick={() => downloadCsv('em-no-template.csv', [[...EM_NO_COLUMNS], ['FABMTL21101199', 'Line #201', 'PA', 'CLEAN', 'LOADING', 'BUFFER STAGE 1-1', '', 'MAKER-01', 'ACTIVE', '']])}
          >
            <Download className="w-3.5 h-3.5" /> Template
          </button>
          <div className="ml-auto flex gap-2">
            <button type="button" className={buttonClass.secondary} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className={buttonClass.primary}
              disabled={!ok.length}
              onClick={() => {
                const res = saveEmNos(ok.map((r) => ({ ...r.record, id: r.existingId })));
                notify(`EM Nos: ${res.added} added, ${res.updated} updated${bad.length ? `, ${bad.length} rows skipped` : ''}`);
                onClose();
              }}
            >
              Import {ok.length} rows
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        <p className="text-slate-500 dark:text-slate-400">
          Columns: <span className="font-mono">{EM_NO_COLUMNS.join(', ')}</span>. Required: em_no, line, process, machine. Line and process must exist in Settings.
        </p>
        <input type="file" accept=".csv,.tsv,.txt" onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} />
        <textarea aria-label="Pasted EM Nos" rows={6} value={text} onChange={(e) => setText(e.target.value)} className={`${inputClass} font-mono`} />
        {preview?.missingColumns.length ? (
          <FieldError errors={[`Missing columns: ${preview.missingColumns.join(', ')}`]} />
        ) : preview ? (
          <>
            <div className="flex gap-3 font-semibold">
              <span className="text-emerald-700 dark:text-emerald-400">{ok.filter((r) => !r.existingId).length} new</span>
              <span className="text-blue-600">{ok.filter((r) => r.existingId).length} update</span>
              <span className="text-rose-600">{bad.length} with errors</span>
            </div>
            <table className="w-full">
              <thead className="text-[10px] uppercase text-slate-500 text-left dark:text-slate-400">
                <tr>
                  <th className="py-1">Row</th>
                  <th className="py-1">EM No</th>
                  <th className="py-1">Line</th>
                  <th className="py-1">Process</th>
                  <th className="py-1">Machine</th>
                  <th className="py-1">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {preview.rows.slice(0, 200).map((r) => (
                  <tr key={r.row}>
                    <td className="py-1 font-mono text-slate-500 dark:text-slate-400">{r.row}</td>
                    <td className="py-1 font-mono">{r.record.emNo}</td>
                    <td className="py-1">{r.record.line}</td>
                    <td className="py-1 font-mono">{r.record.process}</td>
                    <td className="py-1">{r.record.machine}</td>
                    <td className={`py-1 ${r.errors.length ? 'text-rose-600' : 'text-emerald-700'} dark:text-emerald-400`}>{r.errors.length ? r.errors.join('; ') : r.existingId ? 'Update' : 'New'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : null}
      </div>
    </Drawer>
  );
};
