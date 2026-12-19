import React from 'react';
import { ChevronDown, ChevronRight, CloudDownload, Network, Plus, Trash2, Undo2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { EmptyState } from '../../common/EmptyState';
import { buttonClass } from '../../common/Drawer';
import { childLevel, isChanged, type TreeLine } from './orgDraft';
import { BudgetCell, LevelBadge, NodeFields, ParentCell, ProcessCell, smallInput } from './orgCells';
import type { OrgEditor } from './useOrgEditor';

const COLUMNS = 8;
const subIndent = (depth: number) => SUB_INDENT[depth] ?? SUB_INDENT[SUB_INDENT.length - 1];
/** Indent per depth, plant to unit (the lines under the code add the fold button's width). */
const INDENT = ['pl-0', 'pl-5', 'pl-10', 'pl-[60px]', 'pl-20'] as const;
const SUB_INDENT = ['pl-6', 'pl-11', 'pl-16', 'pl-[84px]', 'pl-[104px]'] as const;

interface RowProps {
  line: TreeLine;
  editor: OrgEditor;
  canEdit: boolean;
  canEditBudget: boolean;
  /** Opens the EMS department search to add nodes below this one. */
  onEms?: (key: string) => void;
}

/** The first cell: fold, level and code (typed on a new node), the EMS name below. */
const CodeCell: React.FC<RowProps> = ({ line, editor, canEdit }) => {
  const { t } = useLanguage();
  const { node, depth, hasChildren } = line;
  const open = !editor.folded.has(node.key);
  const problem = editor.problems.get(node.key);
  return (
    <>
    <div className={`flex items-center gap-1.5 min-w-0 ${INDENT[depth] ?? INDENT[INDENT.length - 1]}`}>
      {hasChildren ? (
        <button
          type="button"
          onClick={() => editor.toggle(node.key)}
          aria-label={t('setup.org.toggle', { name: node.code })}
          aria-expanded={open}
          className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
        >
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
      ) : (
        <span className="w-[18px] shrink-0" />
      )}
      {node.isNew && canEdit ? (
        <input
          value={node.code}
          onChange={(e) => editor.update(node.key, { code: e.target.value.trim().toUpperCase() })}
          placeholder={t('setup.org.codePlaceholder')}
          aria-label={t('setup.org.codeOf', { level: t(`setup.org.level.${node.level}`) })}
          aria-invalid={!!problem}
          className={`${smallInput} !w-32 font-mono ${problem ? '!border-rose-500' : ''}`}
          autoFocus
        />
      ) : (
        <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-100 shrink-0" title={node.code}>
          {node.code}
        </span>
      )}
      <LevelBadge level={node.level} />
    </div>
    {node.emsName && (
      <p className={`mt-0.5 truncate text-slate-600 dark:text-slate-300 ${subIndent(depth)}`} title={node.emsName}>
        {node.emsName}
      </p>
    )}
    </>
  );
};

/** Add a node below, delete, or take a deletion back. */
const RowActions: React.FC<RowProps & { deleted: boolean }> = ({ line, editor, deleted, onEms }) => {
  const { t } = useLanguage();
  const { node } = line;
  if (deleted) {
    return (
      <button type="button" onClick={() => editor.restore(node.key)} className={buttonClass.ghost} title={t('setup.org.restore')} aria-label={t('setup.org.restore')}>
        <Undo2 className="w-3.5 h-3.5" />
      </button>
    );
  }
  const below = childLevel(node.level);
  return (
    <span className="inline-flex items-center gap-0.5">
      {below && onEms && !node.isNew && (
        <button
          type="button"
          onClick={() => onEms(node.key)}
          className={buttonClass.ghost}
          title={t('setup.org.addFromEms', { level: t(`setup.org.level.${below}`) })}
          aria-label={t('setup.org.addFromEmsOf', { code: node.code })}
        >
          <CloudDownload className="w-3.5 h-3.5" />
        </button>
      )}
      {below && (
        <button
          type="button"
          onClick={() => editor.add(node.key)}
          className={buttonClass.ghost}
          title={t('setup.org.addBelow', { level: t(`setup.org.level.${below}`) })}
          aria-label={t('setup.org.addBelowOf', { level: t(`setup.org.level.${below}`), code: node.code })}
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={() => editor.remove(node.key)}
        className={`${buttonClass.ghost} hover:!text-rose-600`}
        title={t('setup.org.delete')}
        aria-label={t('setup.org.deleteOf', { code: node.code })}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </span>
  );
};

const OrgRow: React.FC<RowProps> = (props) => {
  const { t } = useLanguage();
  const { line, editor, canEdit, canEditBudget } = props;
  const { node } = line;
  const nodes = editor.draft.nodes;
  const deleted = editor.draft.deleted.has(node.key);
  const changed = !deleted && isChanged(editor.draft, node.key);
  const error = editor.errors.get(node.key) ?? (editor.problems.has(node.key) ? t(`setup.org.problem.${editor.problems.get(node.key)}`) : undefined);
  const editable = canEdit && !deleted;
  const set = (patch: Parameters<OrgEditor['update']>[1]) => editor.update(node.key, patch);
  const tint = deleted ? 'opacity-50 line-through' : changed ? 'bg-blue-50/60 dark:bg-blue-950/30' : '';
  // The frozen code cell needs a solid fill, or the cells scrolling under it show through.
  const frozenFill = changed && !deleted ? 'bg-blue-50 dark:bg-blue-950' : 'bg-surface dark:bg-slate-900';
  return (
    <tr className={`align-top ${tint}`}>
      <td className={`py-1.5 pl-3 pr-2 sticky left-0 z-[1] border-r border-slate-100 dark:border-slate-800 ${frozenFill}`}>
        <CodeCell {...props} />
        {error && (
          <p role="alert" className={`mt-1 text-[11px] text-rose-600 dark:text-rose-300 ${subIndent(line.depth)}`}>
            {error}
          </p>
        )}
      </td>
      <td className="py-1.5 px-2">
        <ParentCell nodes={nodes} node={node} disabled={!editable} onChange={set} />
      </td>
      <td className="py-1.5 px-2">
        <ProcessCell nodes={nodes} node={node} disabled={!editable} onChange={set} catalog={editor.catalog} />
      </td>
      <td className="py-1.5 px-2">
        <BudgetCell nodes={nodes} node={node} disabled={!editable || !canEditBudget} onChange={set} />
      </td>
      <NodeFields node={node} disabled={!editable} onChange={set} />
      <td className="py-1.5 px-2 text-right">{canEdit && <RowActions {...props} deleted={deleted} />}</td>
    </tr>
  );
};

/** Plant › Department › Team › Part › Unit, every cell edited in place. */
export const OrgTreeEditor: React.FC<{ editor: OrgEditor; canEdit: boolean; canEditBudget: boolean; emptyText: string; onEms?: (key: string) => void }> = ({
  editor, canEdit, canEditBudget, emptyText, onEms,
}) => {
  const { t } = useLanguage();
  return (
    <div className="overflow-auto max-h-[calc(100vh-260px)]">
      <table className="w-full min-w-[1560px] table-fixed text-left text-xs" aria-label={t('setup.org.tab')}>
        <thead className="sticky top-0 z-[2] bg-slate-50 dark:bg-slate-800 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <tr>
            <th className="py-2 pl-3 pr-2 w-72 sticky left-0 z-[3] bg-slate-50 dark:bg-slate-800 border-r border-slate-100 dark:border-slate-800">{t('setup.org.col.codeName')}</th>
            <th className="py-2 px-2 w-80">{t('setup.org.col.parent')}</th>
            <th className="py-2 px-2">{t('setup.org.col.processes')}</th>
            <th className="py-2 px-2 w-52">{t('setup.org.col.budget')}</th>
            <th className="py-2 px-2 w-24">{t('setup.org.col.emsCode')}</th>
            <th className="py-2 px-2 w-16 text-center">{t('setup.org.col.active')}</th>
            <th className="py-2 px-2 w-36">{t('setup.org.col.note')}</th>
            <th className="py-2 px-2 w-32">{t('setup.org.col.updated')}</th>
            <th className="py-2 px-2 w-24" aria-label={t('setup.org.col.actions')} />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {editor.lines.length === 0 ? (
            <EmptyState icon={Network} colSpan={COLUMNS}>
              {emptyText}
            </EmptyState>
          ) : (
            editor.lines.map((line) => <OrgRow key={line.node.key} line={line} editor={editor} canEdit={canEdit} canEditBudget={canEditBudget} onEms={onEms} />)
          )}
        </tbody>
      </table>
    </div>
  );
};
