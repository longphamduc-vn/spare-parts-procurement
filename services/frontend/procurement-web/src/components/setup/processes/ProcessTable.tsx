import React, { useEffect, useState } from 'react';
import { Trash2, Undo2, Workflow } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { EmptyState } from '../../common/EmptyState';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import type { ProcessLine } from './processDraft';
import type { ProcessEditor } from './useProcessEditor';

const COLUMNS = 6;

const StatusPill: React.FC<{ active: boolean; deleted: boolean }> = ({ active, deleted }) => {
  if (deleted) {
    return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">Deleted</span>;
  }
  return active ? (
    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">Active</span>
  ) : (
    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">Inactive</span>
  );
};

const ProcessDrawer: React.FC<{ line: ProcessLine; editor: ProcessEditor; canEdit: boolean; onClose: () => void }> = ({ line, editor, canEdit, onClose }) => {
  const { t } = useLanguage();
  const { key, code, values, deleted } = line;
  const editable = canEdit && !deleted;
  const used = code ? editor.usedBy(code) : '';
  const problem = editor.problems.get(key);
  const error = editor.errors.get(code || key) ?? (problem ? t(`setup.processes.problem.${problem}`) : undefined);
  const label = values.name || code || t('setup.processes.new');

  return (
    <Drawer
      open
      onClose={onClose}
      title={code ? `${code} · ${label}` : t('setup.processes.new')}
      subtitle={used || undefined}
      width="max-w-md"
      footer={
        <div className="flex items-center justify-between gap-2">
          {canEdit ? (
            deleted ? (
              <button type="button" onClick={() => editor.restore(key)} className={buttonClass.secondary}>
                <Undo2 className="w-3.5 h-3.5" /> {t('setup.org.restore')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  editor.remove(key);
                  onClose();
                }}
                disabled={!!used}
                title={used ? t('setup.processes.inUse') : t('common.delete')}
                className={buttonClass.danger}
              >
                <Trash2 className="w-3.5 h-3.5" /> {t('common.delete')}
              </button>
            )
          ) : (
            <span />
          )}
          <button type="button" onClick={onClose} className={buttonClass.primary}>
            Done
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div>
          <label className={labelClass}>{t('setup.processes.col.code')}</label>
          {line.isNew && editable ? (
            <input
              value={code}
              onChange={(e) => editor.update(key, { code: e.target.value.trim().toUpperCase() })}
              placeholder={t('setup.processes.codeAuto')}
              aria-label={t('setup.processes.codeOf', { name: label })}
              className={`${inputClass} font-mono`}
            />
          ) : (
            <div className="font-mono font-semibold text-slate-800 dark:text-slate-100 py-1">{code || '—'}</div>
          )}
        </div>
        <div>
          <label className={labelClass}>{t('setup.processes.col.name')}</label>
          <input
            value={values.name}
            disabled={!editable}
            onChange={(e) => editor.update(key, { name: e.target.value })}
            aria-label={t('setup.processes.nameOf', { code: code || label })}
            aria-invalid={!!error}
            className={`${inputClass} ${error ? '!border-rose-500' : ''}`}
            autoFocus={line.isNew && !values.name}
          />
          {error && <p role="alert" className="mt-1 text-[11px] text-rose-600 dark:text-rose-300">{error}</p>}
        </div>
        <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
          <input
            type="checkbox"
            checked={values.active}
            disabled={!editable}
            onChange={(e) => editor.update(key, { active: e.target.checked })}
            aria-label={t('setup.processes.activeOf', { name: label })}
          />
          {t('setup.processes.col.active')}
        </label>
        <div>
          <label className={labelClass}>{t('setup.processes.col.note')}</label>
          <textarea
            rows={3}
            value={values.note}
            disabled={!editable}
            onChange={(e) => editor.update(key, { note: e.target.value })}
            aria-label={t('setup.processes.noteOf', { name: label })}
            className={`${inputClass} resize-y`}
          />
        </div>
        {line.stored && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
            {t('setup.processes.col.updated')}: <span className="font-medium text-slate-700 dark:text-slate-300">{line.stored.updatedBy || '—'}</span>
            {line.stored.updatedAt && <span className="ml-1.5 font-mono tabular-nums">{line.stored.updatedAt.slice(0, 16).replace('T', ' ')}</span>}
          </div>
        )}
      </div>
    </Drawer>
  );
};

/** The process catalog as a clean read-only table; click any row to edit in a right-hand Drawer. */
export const ProcessTable: React.FC<{ editor: ProcessEditor; canEdit: boolean; emptyText: string }> = ({ editor, canEdit, emptyText }) => {
  const { t } = useLanguage();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const openLine = openKey ? editor.lines.find((l) => l.key === openKey) ?? null : null;

  // Automatically open the Drawer for a newly added process so editors can type its name right away.
  useEffect(() => {
    const newest = editor.lines.find((l) => l.isNew && !l.values.name);
    if (newest) setOpenKey(newest.key);
  }, [editor.lines.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="overflow-auto max-h-[calc(100vh-220px)]">
        <table className="w-full text-left text-xs" aria-label={t('setup.processes.tab')}>
          <thead className="sticky top-0 z-[1] bg-slate-50 dark:bg-slate-800 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-2.5 pl-4 pr-3 w-28">{t('setup.processes.col.code')}</th>
              <th className="py-2.5 px-3 w-56">{t('setup.processes.col.name')}</th>
              <th className="py-2.5 px-3 w-56">{t('setup.processes.col.usedBy')}</th>
              <th className="py-2.5 px-3 w-24">{t('setup.processes.col.active')}</th>
              <th className="py-2.5 px-3">{t('setup.processes.col.note')}</th>
              <th className="py-2.5 pl-3 pr-4 w-48">{t('setup.processes.col.updated')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {editor.lines.length === 0 ? (
              <EmptyState icon={Workflow} colSpan={COLUMNS}>
                {emptyText}
              </EmptyState>
            ) : (
              editor.lines.map((line) => {
                const used = line.code ? editor.usedBy(line.code) : '';
                const problem = editor.problems.get(line.key);
                const tint = line.deleted
                  ? 'opacity-50 line-through'
                  : line.changed
                    ? 'bg-blue-50/60 dark:bg-blue-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40';
                return (
                  <tr key={line.key} onClick={() => setOpenKey(line.key)} className={`cursor-pointer transition-colors ${tint}`}>
                    <td className="py-2.5 pl-4 pr-3 font-mono font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">{line.code || '—'}</td>
                    <td className="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-100">
                      {line.values.name || <span className="text-rose-500 font-normal">{problem ? t(`setup.processes.problem.${problem}`) : '—'}</span>}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">{used || '—'}</td>
                    <td className="py-2.5 px-3"><StatusPill active={line.values.active} deleted={line.deleted} /></td>
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 truncate max-w-[320px]" title={line.values.note || undefined}>{line.values.note || '—'}</td>
                    <td className="py-2.5 pl-3 pr-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {line.stored?.updatedBy || '—'}
                      {line.stored?.updatedAt && <span className="ml-1.5 text-[10px] font-mono tabular-nums">{line.stored.updatedAt.slice(0, 10)}</span>}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {openLine && <ProcessDrawer line={openLine} editor={editor} canEdit={canEdit} onClose={() => setOpenKey(null)} />}
    </>
  );
};
