import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useToast } from '../../common/Toast';
import { partToApi, unitToApi } from '../../../services/masterApi';
import type { PartConfig, UnitConfig } from '../../../types/masterData';

/** A part or unit being added or edited in its row of Settings › Organisation. */
export type InlineDraft =
  | {
      kind: 'part';
      isNew: boolean;
      originalCode?: string;
      teamId: string;
      code: string;
      name: string;
      processes: string[];
      department: string;
      active: boolean;
      note: string;
    }
  | {
      kind: 'unit';
      isNew: boolean;
      originalCode?: string;
      partCode: string;
      code: string;
      name: string;
      department: string;
      active: boolean;
      note: string;
    };

const cellInput =
  'w-full px-2 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500';

export const newPartDraft = (teamId: string): InlineDraft =>
  ({ kind: 'part', isNew: true, teamId, code: '', name: '', processes: [], department: '', active: true, note: '' });

export const partDraft = (p: PartConfig): InlineDraft => ({
  kind: 'part', isNew: false, originalCode: p.code, teamId: p.team ?? '', code: p.code, name: p.name,
  processes: p.processes, department: p.department ?? '', active: p.active, note: p.note ?? '',
});

export const newUnitDraft = (part: PartConfig): InlineDraft =>
  ({ kind: 'unit', isNew: true, partCode: part.code, code: '', name: '', department: '', active: true, note: '' });

export const unitDraft = (u: UnitConfig): InlineDraft => ({
  kind: 'unit', isNew: false, originalCode: u.code, partCode: u.part, code: u.code, name: u.name,
  department: u.department ?? '', active: u.active, note: u.note ?? '',
});

interface Props {
  draft: InlineDraft;
  onChange: (draft: InlineDraft) => void;
  /** After a save, or Cancel. */
  onClose: () => void;
  indentClass: string;
  badge: string;
  badgeClass: string;
}

/** The table row where a part or unit is typed in; saves through the master data batch API. */
export const InlineEditorRow: React.FC<Props> = ({ draft, onChange, onClose, indentClass, badge, badgeClass }) => {
  const { t } = useLanguage();
  const { parts, units, processes, saveBatch } = useMasterData();
  const notify = useToast();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const code = draft.code.trim().toUpperCase();
    const name = draft.name.trim();
    if (!code) return setError('Code is required');
    if (!name) return setError('Short name is required');

    setSaving(true);
    setError(null);
    try {
      if (draft.kind === 'part') {
        const old = draft.isNew ? undefined : parts.find((p) => p.code === draft.originalCode);
        const row = partToApi({
          ...old,
          code,
          name,
          team: draft.teamId && draft.teamId !== '__none__' ? draft.teamId : undefined,
          processes: draft.processes,
          department: draft.department.trim() || undefined,
          departmentId: old?.departmentId,
          active: draft.active,
          note: draft.note.trim() || undefined,
        });
        const deletes = !draft.isNew && draft.originalCode && draft.originalCode !== code ? [draft.originalCode] : [];
        const errs = await saveBatch('parts', [row], deletes);
        if (errs.length) {
          setError(errs.map((e) => e.message).join(' · '));
          return;
        }
        notify(`${draft.isNew ? 'Added' : 'Saved'} part ${name}`);
      } else {
        const old = draft.isNew ? undefined : units.find((u) => u.code === draft.originalCode);
        const row = unitToApi({
          ...old,
          code,
          name,
          part: draft.partCode,
          department: draft.department.trim() || undefined,
          departmentId: old?.departmentId,
          active: draft.active,
          note: draft.note.trim() || undefined,
        });
        const deletes = !draft.isNew && draft.originalCode && draft.originalCode !== code ? [draft.originalCode] : [];
        const errs = await saveBatch('units', [row], deletes);
        if (errs.length) {
          setError(errs.map((e) => e.message).join(' · '));
          return;
        }
        notify(`${draft.isNew ? 'Added' : 'Saved'} unit ${name}`);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <tr className="bg-blue-50/70 dark:bg-blue-950/30 border-y border-blue-200 dark:border-blue-800">
      <td className={`py-2 px-3 ${indentClass}`}>
        <div className="flex items-center gap-1.5">
          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${badgeClass}`}>{badge}</span>
          <input
            className={cellInput}
            placeholder="Short name *"
            value={draft.name}
            onChange={(e) => onChange({ ...draft, name: e.target.value })}
            autoFocus
          />
        </div>
        {error && <div className="text-[11px] text-rose-600 mt-1">{error}</div>}
      </td>
      <td className="py-2 px-3 w-32">
        <input
          className={`${cellInput} font-mono uppercase`}
          placeholder="Code *"
          value={draft.code}
          onChange={(e) => onChange({ ...draft, code: e.target.value.toUpperCase() })}
        />
      </td>
      <td className="py-2 px-3 w-52">
        {draft.kind === 'part' ? (
          <div className="flex flex-wrap gap-1">
            {processes.map((pr) => {
              const on = draft.processes.includes(pr.code);
              return (
                <button
                  key={pr.code}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...draft,
                      processes: on ? draft.processes.filter((x) => x !== pr.code) : [...draft.processes, pr.code],
                    })
                  }
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                    on
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'border-slate-300 dark:border-slate-700 text-slate-500 hover:border-blue-400'
                  } dark:text-slate-400`}
                >
                  {pr.code}
                </button>
              );
            })}
          </div>
        ) : (
          <span className="text-slate-500 dark:text-slate-400">—</span>
        )}
      </td>
      <td className="py-2 px-3">
        <input
          className={cellInput}
          placeholder="EMS department"
          value={draft.department}
          onChange={(e) => onChange({ ...draft, department: e.target.value })}
        />
      </td>
      <td className="py-2 px-3 w-20 text-center">
        <input
          type="checkbox"
          checked={draft.active}
          onChange={(e) => onChange({ ...draft, active: e.target.checked })}
          aria-label="Active"
        />
      </td>
      <td className="py-2 px-3 w-40">
        <input
          className={cellInput}
          placeholder="Note"
          value={draft.note}
          onChange={(e) => onChange({ ...draft, note: e.target.value })}
        />
      </td>
      <td className="py-2 px-3 w-36 text-right whitespace-nowrap">
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px]"
          >
            <Check className="w-3 h-3" /> {t('common.save')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-400"
            aria-label={t('common.cancel')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </td>
    </tr>
  );
};
