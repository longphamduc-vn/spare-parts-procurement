import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../common/Toast';
import { DataTable, Column } from '../../common/DataTable';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import type { LineConfig } from '../../../types/masterData';
import { ActiveBadge, ChipMultiSelect, CodeTags, FieldError, ViewSwitch, useMasterView } from './masterUi';
import { LinesGrid } from './LinesGrid';

/** Line ids as EM Nos give them: "#" + floor + two digits (utils/emNoRule.ts). */
const LINE_ID = /^#\d{3}$/;

export const LinesTab: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { t } = useLanguage();
  const { lines, processes, master, usage, upsertLine, removeLine } = useMasterData();
  const notify = useToast();
  const [view, setView] = useMasterView();
  const [editing, setEditing] = useState<{ draft: LineConfig; isNew: boolean } | null>(null);

  const used = (id: string) => usage.line.get(id) ?? { teams: 0, emNos: 0 };
  const teamsOf = (id: string) => master.teams.filter((t) => t.assignedLines.includes(id)).map((t) => t.code || t.id);

  const columns: Column<LineConfig>[] = [
    { key: 'id', header: 'Line', value: (l) => l.id, className: 'font-mono font-bold whitespace-nowrap' },
    { key: 'factory', header: 'Factory', value: (l) => l.factoryId, filterable: true },
    { key: 'floor', header: 'Floor', value: (l) => l.floor, filterable: true },
    { key: 'processes', header: 'Processes', values: (l) => l.processes, filterable: true, render: (l) => <CodeTags codes={l.processes} max={8} /> },
    { key: 'teams', header: 'Teams', value: (l) => used(l.id).teams, render: (l) => <CodeTags codes={teamsOf(l.id)} max={3} empty="no team" /> },
    { key: 'emNos', header: 'EM Nos', value: (l) => used(l.id).emNos, align: 'right', className: 'font-mono' },
    { key: 'status', header: 'Status', value: (l) => (l.active ? 'Active' : 'Inactive'), filterable: true, render: (l) => <ActiveBadge active={l.active} /> },
  ];

  const draft = editing?.draft;
  const errors: string[] = [];
  let strandedEmNos = 0;
  if (draft) {
    if (!draft.id.trim()) errors.push('Line id is required');
    if (editing!.isNew && lines.some((l) => l.id === draft.id.trim())) errors.push(`${draft.id} already exists`);
    if (!draft.processes.length) errors.push('Pick at least one process');
    strandedEmNos = master.emNos.filter((r) => r.line === draft.id && !draft.processes.includes(r.process)).length;
    if (strandedEmNos) {
      const codes = [...new Set(master.emNos.filter((r) => r.line === draft.id && !draft.processes.includes(r.process)).map((r) => r.process))];
      errors.push(`${strandedEmNos} EM Nos on this line use ${codes.join(', ')}; keep those processes or move the EM Nos first`);
    }
  }
  const u = draft ? used(draft.id) : undefined;
  const inUse = u ? u.teams + u.emNos > 0 : false;
  const set = (patch: Partial<LineConfig>) => setEditing((e) => (e ? { ...e, draft: { ...e.draft, ...patch } } : e));
  // Active processes, plus inactive ones the line still has, so they can be removed.
  const processOptions = processes
    .filter((p) => p.active || draft?.processes.includes(p.code))
    .map((p) => ({ value: p.code, hint: p.name + (p.active ? '' : ' (inactive)') }));

  if (view === 'grid') {
    return (
      <div className="space-y-3">
        <ViewSwitch view={view} onChange={setView} />
        <LinesGrid canEdit={canEdit} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <ViewSwitch view={view} onChange={setView} />
      <DataTable
        rows={lines}
        columns={columns}
        rowKey={(l) => l.id}
        ariaLabel="lines"
        searchPlaceholder="Line, floor or process…"
        onRowClick={(l) => setEditing({ draft: { ...l, processes: [...l.processes] }, isNew: false })}
        rowClassName={(l) => (l.active ? '' : 'opacity-60')}
        toolbar={
          canEdit && (
            <button
              type="button"
              className={buttonClass.primary}
              onClick={() => setEditing({ draft: { id: '#', factoryId: 'FA', floor: '', processes: [], active: true }, isNew: true })}
            >
              <Plus className="w-3.5 h-3.5" /> New line
            </button>
          )
        }
      />

      {draft && (
        <Drawer
          open
          onClose={() => setEditing(null)}
          title={editing!.isNew ? 'New line' : draft.id}
          subtitle="Processes picked here limit which EM Nos and purchases can use this line."
          footer={
            <div className="flex items-center gap-2">
              {canEdit && !editing!.isNew && (
                <button
                  type="button"
                  className={buttonClass.danger}
                  disabled={inUse}
                  title={inUse ? 'Used by teams or EM Nos: make it inactive instead' : undefined}
                  onClick={() => {
                    removeLine(draft.id);
                    notify(`Deleted ${draft.id}`);
                    setEditing(null);
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" /> {t('common.delete')}
                </button>
              )}
              <div className="ml-auto flex gap-2">
                <button type="button" className={buttonClass.secondary} onClick={() => setEditing(null)}>
                  {canEdit ? t('common.cancel') : t('common.close')}
                </button>
                {canEdit && (
                  <button
                    type="button"
                    className={buttonClass.primary}
                    disabled={errors.length > 0}
                    onClick={() => {
                      upsertLine({ ...draft, id: draft.id.trim(), floor: draft.floor?.trim() || undefined, note: draft.note?.trim() || undefined });
                      notify(`Saved ${draft.id.trim()}`);
                      setEditing(null);
                    }}
                  >
                    Save
                  </button>
                )}
              </div>
            </div>
          }
        >
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className={labelClass} htmlFor="line-id">Line *</label>
                <input
                  id="line-id"
                  value={draft.id}
                  disabled={!canEdit || !editing!.isNew}
                  onChange={(e) => set({ id: e.target.value })}
                  placeholder="#201"
                  className={`${inputClass} font-mono`}
                />
                {editing!.isNew && !LINE_ID.test(draft.id.trim()) && (
                  <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">{t('emNo.lineIdHint')}</p>
                )}
              </div>
              <div>
                <label className={labelClass} htmlFor="line-factory">Factory</label>
                <input id="line-factory" value={draft.factoryId} disabled={!canEdit} onChange={(e) => set({ factoryId: e.target.value.toUpperCase() })} className={inputClass} />
              </div>
              <div>
                <label className={labelClass} htmlFor="line-floor">Floor</label>
                <input id="line-floor" value={draft.floor ?? ''} disabled={!canEdit} onChange={(e) => set({ floor: e.target.value })} className={inputClass} />
              </div>
            </div>
            <div>
              <span className={labelClass}>Processes run on this line *</span>
              <ChipMultiSelect label="Line processes" options={processOptions} value={draft.processes} onChange={(v) => set({ processes: v })} disabled={!canEdit} />
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={draft.active} disabled={!canEdit} onChange={(e) => set({ active: e.target.checked })} />
              Active (inactive lines are hidden from new purchases)
            </label>
            <div>
              <label className={labelClass} htmlFor="line-note">Note</label>
              <textarea id="line-note" rows={2} value={draft.note ?? ''} disabled={!canEdit} onChange={(e) => set({ note: e.target.value })} className={inputClass} />
            </div>
            {!editing!.isNew && u && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 space-y-1.5">
                <div className="font-bold">Linked records</div>
                <div>
                  Teams ({u.teams}): <CodeTags codes={teamsOf(draft.id)} max={20} />
                </div>
                <div>EM Nos on this line: {u.emNos}</div>
              </div>
            )}
            <FieldError errors={canEdit ? errors : []} />
          </div>
        </Drawer>
      )}
    </div>
  );
};
