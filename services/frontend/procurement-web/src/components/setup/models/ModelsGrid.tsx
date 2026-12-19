import React from 'react';
import { Boxes, Trash2, Undo2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { formatSyncTime } from '../../../utils/itemSync';
import { EmptyState } from '../../common/EmptyState';
import { buttonClass } from '../../common/Drawer';
import { smallInput } from '../organisation/orgCells';
import { useProcessName } from '../processNames';
import type { ModelLine } from './modelsDraft';
import type { ModelsEditor } from './useModelsEditor';

const COLUMNS = 7;
const MUTED = 'text-slate-600 dark:text-slate-300';

interface RowProps {
  line: ModelLine;
  editor: ModelsEditor;
  canEdit: boolean;
}

/** A new row picks its line, then a process the line runs, then types the model. */
const NewCells: React.FC<RowProps> = ({ line, editor }) => {
  const { t } = useLanguage();
  const nameOf = useProcessName();
  const processes = editor.lineInfo.get(line.line)?.processes ?? [];
  const set = (patch: Partial<ModelLine>) => editor.updateNew(line.key, patch);
  return (
    <>
      <td className="py-1.5 px-2">
        <select value={line.line} onChange={(e) => set({ line: e.target.value })} aria-label={t('models.col.line')} className={`${smallInput} font-mono`}>
          <option value="">{t('models.pickLine')}</option>
          {editor.lineList.map((l) => <option key={l.id} value={l.id}>{l.id}</option>)}
        </select>
      </td>
      <td className="py-1.5 px-2">
        <select value={line.process} disabled={!line.line} onChange={(e) => set({ process: e.target.value })} aria-label={t('models.col.process')} className={smallInput}>
          <option value="">{t('models.pickProcess')}</option>
          {processes.map((p) => <option key={p} value={p}>{nameOf(p)}</option>)}
        </select>
      </td>
      <td className="py-1.5 px-2">
        <input value={line.model} onChange={(e) => set({ model: e.target.value })} placeholder={t('models.col.model')} aria-label={t('models.col.model')} className={smallInput} />
      </td>
    </>
  );
};

const StoredCells: React.FC<{ line: ModelLine }> = ({ line }) => {
  const nameOf = useProcessName();
  return (
    <>
      <td className={`py-1.5 px-2 font-mono tabular-nums ${MUTED}`}>{line.line}</td>
      <td className={`py-1.5 px-2 truncate ${MUTED}`} title={line.process}>{nameOf(line.process)}</td>
      <td className="py-1.5 px-2 truncate font-semibold text-slate-800 dark:text-slate-100" title={line.model}>{line.model}</td>
    </>
  );
};

const RowAction: React.FC<RowProps> = ({ line, editor }) => {
  const { t } = useLanguage();
  if (line.deleted) {
    return (
      <button type="button" onClick={() => editor.restore(line.key)} className={buttonClass.ghost} title={t('setup.org.restore')} aria-label={t('setup.org.restore')}>
        <Undo2 className="w-3.5 h-3.5" />
      </button>
    );
  }
  return (
    <button type="button" onClick={() => editor.remove([line.key])} className={`${buttonClass.ghost} hover:!text-rose-600`} title={t('common.delete')} aria-label={t('models.deleteOf', { model: line.model || '—' })}>
      <Trash2 className="w-3.5 h-3.5" />
    </button>
  );
};

const ModelRow: React.FC<RowProps> = (props) => {
  const { t } = useLanguage();
  const { line, editor, canEdit } = props;
  const problem = editor.problems.get(line.key);
  const error = editor.errors.get(line.key) ?? (problem ? t(`models.problem.${problem}`) : undefined);
  const tint = line.deleted ? 'opacity-50 line-through' : line.changed ? 'bg-blue-50/60 dark:bg-blue-950/30' : '';
  const saved = line.stored ? [line.stored.updated_by, formatSyncTime(line.stored.updated_at)].filter(Boolean).join(' · ') : '';
  return (
    <>
      <tr className={`align-middle ${tint}`}>
        {canEdit && (
          <td className="py-1.5 pl-3 pr-1">
            <input type="checkbox" checked={editor.selection.selected.has(line.key)} onChange={() => editor.selection.toggle(line.key)} aria-label={t('setup.selectRow', { name: line.model || line.key })} />
          </td>
        )}
        {line.isNew && canEdit ? <NewCells {...props} /> : <StoredCells line={line} />}
        <td className="py-1.5 px-2 text-center">
          <input type="checkbox" checked={line.isPlanned} disabled={!canEdit || line.deleted} onChange={(e) => editor.setPlanned(line.key, e.target.checked)} aria-label={t('models.plannedOf', { model: line.model || '—' })} />
        </td>
        <td className={`py-1.5 px-2 truncate text-[10px] ${MUTED}`} title={saved}>{saved || '—'}</td>
        <td className="py-1.5 px-2 text-right">{canEdit && <RowAction {...props} />}</td>
      </tr>
      {error && (
        <tr>
          <td colSpan={COLUMNS} className="px-3 pb-1.5 text-[11px] text-rose-600 dark:text-rose-300" role="alert">{error}</td>
        </tr>
      )}
    </>
  );
};

/** One row per line, process and model; the planned flag edited in place, new rows typed in. */
export const ModelsGrid: React.FC<{ editor: ModelsEditor; canEdit: boolean; emptyText: string }> = ({ editor, canEdit, emptyText }) => {
  const { t } = useLanguage();
  const { rows, selection } = editor;
  const allSelected = rows.length > 0 && rows.every((l) => selection.selected.has(l.key));
  return (
    <div className="overflow-auto max-h-[calc(100vh-260px)]">
      <table className="w-full min-w-[900px] table-fixed text-left text-xs" aria-label={t('models.tab')}>
        <thead className="sticky top-0 z-[2] bg-slate-50 dark:bg-slate-800 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <tr>
            {canEdit && (
              <th className="w-8 pl-3 pr-1 py-2">
                <input type="checkbox" checked={allSelected} onChange={selection.toggleAll} aria-label={t('setup.selectAll')} />
              </th>
            )}
            <th className="py-2 px-2 w-36">{t('models.col.line')}</th>
            <th className="py-2 px-2 w-48">{t('models.col.process')}</th>
            <th className="py-2 px-2">{t('models.col.model')}</th>
            <th className="py-2 px-2 w-28 text-center">{t('models.col.planned')}</th>
            <th className="py-2 px-2 w-48">{t('models.col.updatedBy')}</th>
            <th className="py-2 px-2 w-12" aria-label={t('setup.org.col.actions')} />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.length === 0 ? (
            <EmptyState icon={Boxes} colSpan={canEdit ? COLUMNS : COLUMNS - 1}>{emptyText}</EmptyState>
          ) : (
            rows.map((line) => <ModelRow key={line.key} line={line} editor={editor} canEdit={canEdit} />)
          )}
        </tbody>
      </table>
    </div>
  );
};
