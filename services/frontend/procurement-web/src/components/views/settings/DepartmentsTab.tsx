import React, { useState } from 'react';
import { Building2, Plus, Save, Trash2 } from 'lucide-react';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';
import { departmentToApi } from '../../../services/masterApi';
import type { DepartmentConfig } from '../../../types/masterData';
import { buttonClass, inputClass } from '../../common/Drawer';
import { useToast } from '../../common/Toast';

const EMPTY: DepartmentConfig = { code: '', name: '', kind: 'TECH', active: true };

/**
 * Settings > Master data > Departments (docs/plans/permissions-plan.md): Tech Team 1, Tech Team 2
 * (TECH: teams, parts, processes, its own LEC) and Purchase Team, Cost Team, ... (SUPPORT).
 * ADMIN keeps the list; each team belongs to one department (Organisation tab).
 */
export const DepartmentsTab: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { departments, master, saveBatch } = useMasterData();
  const { t } = useLanguage();
  const notify = useToast();
  const [draft, setDraft] = useState<DepartmentConfig>(EMPTY);
  const [edits, setEdits] = useState<Record<string, DepartmentConfig>>({});
  const [busy, setBusy] = useState(false);

  const teamsOf = (code: string) => master.teams.filter((tm) => tm.deptCode === code);
  const unassigned = master.teams.filter((tm) => !tm.deptCode);

  const run = async (upserts: DepartmentConfig[], deletes: string[], done: () => void) => {
    setBusy(true);
    const problems = await saveBatch('departments', upserts.map(departmentToApi), deletes);
    setBusy(false);
    if (problems.length) notify(problems.map((p) => p.message).join(' '), { tone: 'warning' });
    else done();
  };

  const add = () =>
    void run([{ ...draft, code: draft.code.trim().toUpperCase(), name: draft.name.trim() }], [], () => setDraft(EMPTY));
  const saveRow = (code: string) =>
    void run([edits[code]], [], () => setEdits(({ [code]: _gone, ...rest }) => rest));
  const remove = (code: string) => void run([], [code], () => undefined);

  const row = (d: DepartmentConfig) => edits[d.code] ?? d;
  const change = (d: DepartmentConfig, patch: Partial<DepartmentConfig>) =>
    setEdits((prev) => ({ ...prev, [d.code]: { ...row(d), ...patch } }));

  return (
    <section aria-label="Departments" className="space-y-3 text-sm">
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {t(
          'departments.hint',
          'Tech departments have teams, parts and processes and their own LEC; support departments (Purchase, Cost) take part in the workflow. Departments do not see each other’s data.',
        )}
      </p>
      {unassigned.length > 0 && (
        <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
          {t('departments.unassigned', 'Teams without a department:')} {unassigned.map((tm) => tm.name).join(', ')}
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 dark:bg-slate-900 text-left text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-2 px-3 w-32">Code</th>
              <th className="py-2 px-3">Name</th>
              <th className="py-2 px-3 w-32">Kind</th>
              <th className="py-2 px-3 w-20">Active</th>
              <th className="py-2 px-3">Teams</th>
              {canEdit && <th className="py-2 px-3 w-28" />}
            </tr>
          </thead>
          <tbody>
            {departments.length === 0 && (
              <tr>
                <td colSpan={canEdit ? 6 : 5} className="py-6 text-center text-slate-500 dark:text-slate-400">
                  {t('departments.empty', 'No department yet.')}
                </td>
              </tr>
            )}
            {departments.map((d) => {
              const r = row(d);
              const teams = teamsOf(d.code);
              return (
                <tr key={d.code} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-2 px-3 font-mono font-bold">
                    <Building2 className="inline w-3.5 h-3.5 mr-1 text-blue-600" />
                    {d.code}
                  </td>
                  <td className="py-2 px-3">
                    {canEdit ? (
                      <input aria-label={`Name of ${d.code}`} className={inputClass} value={r.name} onChange={(e) => change(d, { name: e.target.value })} />
                    ) : (
                      d.name
                    )}
                  </td>
                  <td className="py-2 px-3">
                    {canEdit ? (
                      <select aria-label={`Kind of ${d.code}`} className={inputClass} value={r.kind} onChange={(e) => change(d, { kind: e.target.value as DepartmentConfig['kind'] })}>
                        <option value="TECH">TECH</option>
                        <option value="SUPPORT">SUPPORT</option>
                      </select>
                    ) : (
                      d.kind
                    )}
                  </td>
                  <td className="py-2 px-3">
                    <input
                      type="checkbox"
                      aria-label={`${d.code} active`}
                      disabled={!canEdit}
                      checked={r.active}
                      onChange={(e) => change(d, { active: e.target.checked })}
                    />
                  </td>
                  <td className="py-2 px-3 text-slate-500 dark:text-slate-400">{teams.map((tm) => tm.name).join(', ') || '—'}</td>
                  {canEdit && (
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      {edits[d.code] && (
                        <button type="button" disabled={busy} onClick={() => saveRow(d.code)} className="mr-2 text-blue-600" aria-label={`Save ${d.code}`}>
                          <Save className="inline w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy || teams.length > 0}
                        title={teams.length ? 'Move its teams first' : undefined}
                        onClick={() => remove(d.code)}
                        className="text-rose-600 disabled:text-slate-300"
                        aria-label={`Delete ${d.code}`}
                      >
                        <Trash2 className="inline w-3.5 h-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <div className="flex flex-wrap items-end gap-2">
          <input aria-label="New department code" placeholder="TECH-2" className={`${inputClass} w-32 font-mono uppercase`} value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} />
          <input aria-label="New department name" placeholder="Tech Team 2" className={`${inputClass} w-64`} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <select aria-label="New department kind" className={`${inputClass} w-32`} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as DepartmentConfig['kind'] })}>
            <option value="TECH">TECH</option>
            <option value="SUPPORT">SUPPORT</option>
          </select>
          <button type="button" disabled={busy || !draft.code.trim() || !draft.name.trim()} onClick={add} className={buttonClass.primary}>
            <Plus className="inline w-3.5 h-3.5" /> {t('departments.add', 'Add department')}
          </button>
        </div>
      )}
    </section>
  );
};
