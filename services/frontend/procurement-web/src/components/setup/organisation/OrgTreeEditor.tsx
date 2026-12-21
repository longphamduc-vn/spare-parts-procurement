import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, CloudDownload, Network, Plus, Trash2, Undo2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { EmptyState } from '../../common/EmptyState';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import { ProcessTags } from '../processNames';
import { childLevel, effectiveBudget, isChanged, shownProcesses, type DraftNode, type TreeLine } from './orgDraft';
import { BudgetCell, LevelBadge, ParentCell, ProcessCell } from './orgCells';
import type { OrgEditor } from './useOrgEditor';

const OrgNodeDrawer: React.FC<{
  node: DraftNode;
  editor: OrgEditor;
  canEdit: boolean;
  canEditBudget: boolean;
  onEms?: (key: string) => void;
  onClose: () => void;
}> = ({ node, editor, canEdit, canEditBudget, onEms, onClose }) => {
  const { t } = useLanguage();
  const nodes = editor.draft.nodes;
  const deleted = editor.draft.deleted.has(node.key);
  const editable = canEdit && !deleted;
  const below = childLevel(node.level);
  const problem = editor.problems.get(node.key);
  const error = editor.errors.get(node.key) ?? (problem ? t(`setup.org.problem.${problem}`) : undefined);
  const set = (patch: Partial<DraftNode>) => editor.update(node.key, patch);

  return (
    <Drawer
      open
      onClose={onClose}
      title={
        <span className="inline-flex items-center gap-2">
          <span className="font-mono">{node.code || t('setup.org.codePlaceholder')}</span>
          <LevelBadge level={node.level} />
        </span>
      }
      subtitle={node.emsName || undefined}
      width="max-w-lg"
      footer={
        <div className="flex items-center justify-between gap-2">
          {canEdit ? (
            deleted ? (
              <button type="button" onClick={() => editor.restore(node.key)} className={buttonClass.secondary}>
                <Undo2 className="w-3.5 h-3.5" /> {t('setup.org.restore')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  editor.remove(node.key);
                  onClose();
                }}
                className={buttonClass.danger}
              >
                <Trash2 className="w-3.5 h-3.5" /> {t('setup.org.delete')}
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
        {error && <p role="alert" className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">{error}</p>}
        {node.isNew && editable && (
          <div>
            <label className={labelClass}>{t('setup.org.col.code')}</label>
            <input
              value={node.code}
              onChange={(e) => set({ code: e.target.value.trim().toUpperCase() })}
              placeholder={t('setup.org.codePlaceholder')}
              aria-label={t('setup.org.codeOf', { level: t(`setup.org.level.${node.level}`) })}
              aria-invalid={!!problem}
              className={`${inputClass} font-mono ${problem ? '!border-rose-500' : ''}`}
              autoFocus
            />
          </div>
        )}
        {node.level !== 'PLANT' && (
          <div>
            <span className={labelClass}>{t('setup.org.col.parent')}</span>
            <ParentCell nodes={nodes} node={node} disabled={!editable} onChange={set} />
          </div>
        )}
        <div>
          <span className={labelClass}>{t('setup.org.col.processes')}</span>
          <ProcessCell nodes={nodes} node={node} disabled={!editable} onChange={set} catalog={editor.catalog} />
        </div>
        <div>
          <span className={labelClass}>{t('setup.org.col.budget')}</span>
          <BudgetCell nodes={nodes} node={node} disabled={!editable || !canEditBudget} onChange={set} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>{t('setup.org.col.emsCode')}</label>
            <input
              value={node.emsCode}
              disabled={!editable}
              onChange={(e) => set({ emsCode: e.target.value.trim() })}
              aria-label={t('setup.org.emsCodeOf', { code: node.code })}
              className={`${inputClass} font-mono`}
            />
          </div>
          <label className="inline-flex items-center gap-2 self-end pb-1.5 font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={node.isActive}
              disabled={!editable}
              onChange={(e) => set({ isActive: e.target.checked })}
              aria-label={t('setup.org.activeOf', { code: node.code })}
            />
            {t('setup.org.col.active')}
          </label>
        </div>
        <div>
          <label className={labelClass}>{t('setup.org.col.note')}</label>
          <textarea
            rows={2}
            value={node.note}
            disabled={!editable}
            onChange={(e) => set({ note: e.target.value })}
            aria-label={t('setup.org.noteOf', { code: node.code })}
            className={`${inputClass} resize-y`}
          />
        </div>
        {below && editable && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => editor.add(node.key)}
              className={buttonClass.secondary}
            >
              <Plus className="w-3.5 h-3.5" /> {t('setup.org.addBelow', { level: t(`setup.org.level.${below}`) })}
            </button>
            {onEms && !node.isNew && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEms(node.key);
                }}
                className={buttonClass.secondary}
              >
                <CloudDownload className="w-3.5 h-3.5" /> {t('setup.org.addFromEms', { level: t(`setup.org.level.${below}`) })}
              </button>
            )}
          </div>
        )}
        {(node.updatedBy || node.updatedAt) && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
            {t('setup.org.col.updated')}: <span className="font-medium text-slate-700 dark:text-slate-300">{node.updatedBy || '—'}</span>
            {node.updatedAt && <span className="ml-1.5 font-mono tabular-nums">{node.updatedAt.slice(0, 16).replace('T', ' ')}</span>}
          </div>
        )}
      </div>
    </Drawer>
  );
};

const INDENT = ['pl-0', 'pl-5', 'pl-10', 'pl-[60px]', 'pl-20'] as const;
const SUB_INDENT = ['pl-6', 'pl-11', 'pl-16', 'pl-[84px]', 'pl-[104px]'] as const;

/** Plant › Department › Team › Part › Unit as a clean read-only table/tree; click any row to edit in a Drawer. */
export const OrgTreeEditor: React.FC<{ editor: OrgEditor; canEdit: boolean; canEditBudget: boolean; emptyText: string; onEms?: (key: string) => void }> = ({
  editor, canEdit, canEditBudget, emptyText, onEms,
}) => {
  const { t } = useLanguage();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const showParent = editor.view === 'table';
  const colSpan = showParent ? 8 : 7;
  const nodes = editor.draft.nodes;
  const openNode = openKey ? nodes.get(openKey) ?? null : null;

  // Automatically open the Drawer for a newly added node so editors can enter its code right away.
  useEffect(() => {
    const newest = [...nodes.values()].find((n) => n.isNew && !n.code);
    if (newest) setOpenKey(newest.key);
  }, [nodes.size]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="overflow-auto max-h-[calc(100vh-260px)]">
        <table className="w-full text-left text-xs" aria-label={t('setup.org.tab')}>
          <thead className="sticky top-0 z-[2] bg-slate-50 dark:bg-slate-800 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-2.5 pl-4 pr-3 min-w-[260px]">{t('setup.org.col.codeName')}</th>
              {showParent && <th className="py-2.5 px-3 w-64">{t('setup.org.col.parent')}</th>}
              <th className="py-2.5 px-3 min-w-[200px]">{t('setup.org.col.processes')}</th>
              <th className="py-2.5 px-3 w-28">{t('setup.org.col.budget')}</th>
              <th className="py-2.5 px-3 w-24">{t('setup.org.col.emsCode')}</th>
              <th className="py-2.5 px-3 w-20">{t('setup.org.col.active')}</th>
              <th className="py-2.5 px-3 w-48">{t('setup.org.col.note')}</th>
              <th className="py-2.5 pl-3 pr-4 w-44">{t('setup.org.col.updated')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {editor.lines.length === 0 ? (
              <EmptyState icon={Network} colSpan={colSpan}>
                {emptyText}
              </EmptyState>
            ) : (
              editor.lines.map((line: TreeLine) => {
                const { node, depth, hasChildren } = line;
                const open = !editor.folded.has(node.key);
                const deleted = editor.draft.deleted.has(node.key);
                const changed = !deleted && isChanged(editor.draft, node.key);
                const error = editor.errors.get(node.key) ?? (editor.problems.has(node.key) ? t(`setup.org.problem.${editor.problems.get(node.key)}`) : undefined);
                const parent = node.parentKey ? nodes.get(node.parentKey) : undefined;
                const inheritedBudget = node.budgetKey ? '' : effectiveBudget(nodes, node.key);
                const ownBudget = node.budgetKey ? nodes.get(node.budgetKey)?.code : '';
                const processes = shownProcesses(nodes, node.key);
                const indent = showParent ? '' : INDENT[depth] ?? INDENT[INDENT.length - 1];
                const subIndent = showParent ? 'pl-0' : SUB_INDENT[depth] ?? SUB_INDENT[SUB_INDENT.length - 1];
                const tint = deleted
                  ? 'opacity-50 line-through'
                  : changed
                    ? 'bg-blue-50/60 dark:bg-blue-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40';
                return (
                  <tr key={node.key} onClick={() => setOpenKey(node.key)} className={`cursor-pointer transition-colors ${tint}`}>
                    <td className="py-2.5 pl-4 pr-3">
                      <div className={`flex items-center gap-1.5 min-w-0 ${indent}`}>
                        {!showParent && (hasChildren ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              editor.toggle(node.key);
                            }}
                            aria-label={t('setup.org.toggle', { name: node.code })}
                            aria-expanded={open}
                            className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                          >
                            {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          </button>
                        ) : (
                          <span className="w-[18px] shrink-0" />
                        ))}
                        <span className="font-mono font-bold text-slate-800 dark:text-slate-100 shrink-0" title={node.code}>
                          {node.code || '—'}
                        </span>
                        <LevelBadge level={node.level} />
                      </div>
                      {node.emsName && (
                        <div className={`mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate ${subIndent}`} title={node.emsName}>
                          {node.emsName}
                        </div>
                      )}
                      {error && <p role="alert" className={`mt-1 text-[11px] text-rose-600 dark:text-rose-300 ${subIndent}`}>{error}</p>}
                    </td>
                    {showParent && (
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 truncate" title={parent ? `${parent.code} · ${parent.emsName}` : undefined}>
                        {parent ? `${parent.code}${parent.emsName ? ` · ${parent.emsName}` : ''}` : '—'}
                      </td>
                    )}
                    <td className="py-2.5 px-3">
                      {processes.length ? <ProcessTags codes={processes} max={4} /> : <span className="text-slate-500 dark:text-slate-400">—</span>}
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      {ownBudget ? (
                        <span className="font-semibold text-slate-800 dark:text-slate-100">{ownBudget}</span>
                      ) : inheritedBudget ? (
                        <span className="text-slate-500 dark:text-slate-400" title={t('setup.org.budgetInherited', { code: inheritedBudget })}>↳ {inheritedBudget}</span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">{node.emsCode || '—'}</td>
                    <td className="py-2.5 px-3">
                      {deleted ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">Deleted</span>
                      ) : node.isActive ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">Active</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">Inactive</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 truncate max-w-[200px]" title={node.note || undefined}>{node.note || '—'}</td>
                    <td className="py-2.5 pl-3 pr-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {node.updatedBy || '—'}
                      {node.updatedAt && <span className="ml-1.5 text-[10px] font-mono tabular-nums">{node.updatedAt.slice(0, 10)}</span>}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {openNode && (
        <OrgNodeDrawer
          node={openNode}
          editor={editor}
          canEdit={canEdit}
          canEditBudget={canEditBudget}
          onEms={onEms}
          onClose={() => setOpenKey(null)}
        />
      )}
    </>
  );
};
