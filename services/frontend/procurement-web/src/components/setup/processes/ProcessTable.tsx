import React from 'react';
import { Trash2, Undo2, Workflow } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { EmptyState } from '../../common/EmptyState';
import { buttonClass, inputClass } from '../../common/Drawer';
import type { ProcessLine } from './processDraft';
import type { ProcessEditor } from './useProcessEditor';

const COLUMNS = 7;
const small = `${inputClass} !py-1`;

/** Delete (off while the process is used), or take a deletion back. */
const RowActions: React.FC<{ line: ProcessLine; editor: ProcessEditor; used: string; label: string }> = ({ line, editor, used, label }) => {
  const { t } = useLanguage();
  const { key, deleted } = line;
  if (deleted) {
    return (
      <button type="button" onClick={() => editor.restore(key)} className={buttonClass.ghost} title={t('setup.org.restore')} aria-label={t('setup.org.restore')}>
        <Undo2 className="w-3.5 h-3.5" />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => editor.remove(key)}
      disabled={!!used}
      title={used ? t('setup.processes.inUse') : t('common.delete')}
      aria-label={t('setup.processes.deleteOf', { name: label })}
      className={`${buttonClass.ghost} hover:!text-rose-600 disabled:opacity-40`}
    >
      <Trash2 className="w-3.5 h-3.5" />
    </button>
  );
};

/** Who saved the process last, and when. */
const UpdatedCell: React.FC<{ line: ProcessLine }> = ({ line: { stored } }) => (
  <td className="py-1.5 px-2 text-slate-600 dark:text-slate-300">
    <div className="truncate" title={stored?.updatedBy}>{stored?.updatedBy || '—'}</div>
    {stored?.updatedAt && <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">{stored.updatedAt.slice(0, 16).replace('T', ' ')}</div>}
  </td>
);

const ProcessRow: React.FC<{ line: ProcessLine; editor: ProcessEditor; canEdit: boolean }> = ({ line, editor, canEdit }) => {
  const { t } = useLanguage();
  const { key, code, values, deleted, changed } = line;
  const editable = canEdit && !deleted;
  const used = code ? editor.usedBy(code) : '';
  const problem = editor.problems.get(key);
  const error = editor.errors.get(code || key) ?? (problem ? t(`setup.processes.problem.${problem}`) : undefined);
  const label = values.name || code || t('setup.processes.new');
  const tint = deleted ? 'opacity-50 line-through' : changed ? 'bg-blue-50/60 dark:bg-blue-950/30' : '';
  return (
    <tr className={`align-top ${tint}`}>
      <td className="py-1.5 pl-3 pr-2">
        {line.isNew && editable ? (
          <input
            value={code}
            onChange={(e) => editor.update(key, { code: e.target.value.trim().toUpperCase() })}
            placeholder={t('setup.processes.codeAuto')}
            aria-label={t('setup.processes.codeOf', { name: label })}
            className={`${small} font-mono`}
          />
        ) : (
          <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-100">{code}</span>
        )}
      </td>
      <td className="py-1.5 px-2">
        <input
          value={values.name}
          disabled={!editable}
          onChange={(e) => editor.update(key, { name: e.target.value })}
          aria-label={t('setup.processes.nameOf', { code: code || label })}
          aria-invalid={!!error}
          className={`${small} ${error ? '!border-rose-500' : ''}`}
          autoFocus={line.isNew && !values.name}
        />
        {error && <p role="alert" className="mt-1 text-[11px] text-rose-600 dark:text-rose-300">{error}</p>}
      </td>
      <td className="py-1.5 px-2 truncate text-slate-600 dark:text-slate-300" title={used || undefined}>{used || '—'}</td>
      <td className="py-1.5 px-2 text-center">
        <input type="checkbox" checked={values.active} disabled={!editable} onChange={(e) => editor.update(key, { active: e.target.checked })} aria-label={t('setup.processes.activeOf', { name: label })} />
      </td>
      <td className="py-1.5 px-2">
        <input
          value={values.note}
          disabled={!editable}
          onChange={(e) => editor.update(key, { note: e.target.value })}
          title={values.note || undefined}
          aria-label={t('setup.processes.noteOf', { name: label })}
          className={`${small} ${values.note ? '' : '!border-transparent !bg-transparent hover:!border-slate-300 dark:hover:!border-slate-700 focus:!border-blue-500 focus:!bg-surface dark:focus:!bg-slate-900'}`}
        />
      </td>
      <UpdatedCell line={line} />
      <td className="py-1.5 px-2 text-right">{canEdit && <RowActions line={line} editor={editor} used={used} label={label} />}</td>
    </tr>
  );
};

/** The process catalog, every cell edited in place. */
export const ProcessTable: React.FC<{ editor: ProcessEditor; canEdit: boolean; emptyText: string }> = ({ editor, canEdit, emptyText }) => {
  const { t } = useLanguage();
  return (
    <div className="overflow-auto max-h-[calc(100vh-220px)]">
      <table className="w-full table-fixed text-left text-xs" aria-label={t('setup.processes.tab')}>
        <thead className="sticky top-0 z-[1] bg-slate-50 dark:bg-slate-800 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <tr>
            <th className="py-2 pl-3 pr-2 w-32">{t('setup.processes.col.code')}</th>
            <th className="py-2 px-2 w-72">{t('setup.processes.col.name')}</th>
            <th className="py-2 px-2 w-56">{t('setup.processes.col.usedBy')}</th>
            <th className="py-2 px-2 w-20 text-center">{t('setup.processes.col.active')}</th>
            <th className="py-2 px-2">{t('setup.processes.col.note')}</th>
            <th className="py-2 px-2 w-32">{t('setup.processes.col.updated')}</th>
            <th className="py-2 px-2 w-14" aria-label={t('setup.org.col.actions')} />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {editor.lines.length === 0 ? (
            <EmptyState icon={Workflow} colSpan={COLUMNS}>
              {emptyText}
            </EmptyState>
          ) : (
            editor.lines.map((line) => <ProcessRow key={line.key} line={line} editor={editor} canEdit={canEdit} />)
          )}
        </tbody>
      </table>
    </div>
  );
};
