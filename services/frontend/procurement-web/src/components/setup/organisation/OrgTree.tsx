import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Network } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { EmptyState } from '../../common/EmptyState';
import { CodeTags } from '../../views/settings/masterUi';
import { BudgetCell, KindBadge } from './orgUi';
import { nodeId, type OrgNode } from './orgModel';

const INDENT = ['pl-3', 'pl-8', 'pl-14', 'pl-20'] as const;
const COLUMNS = 4;

interface TreeProps {
  nodes: readonly OrgNode[];
  /** A click on a team, part or unit; departments only fold. */
  onOpen?: (node: OrgNode) => void;
  /** One line when there are no nodes. */
  emptyText: string;
}

interface RowProps {
  node: OrgNode;
  depth: number;
  collapsed: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onOpen?: (node: OrgNode) => void;
}

const TreeRow: React.FC<RowProps> = ({ node, depth, collapsed, onToggle, onOpen }) => {
  const { t } = useLanguage();
  const id = nodeId(node.kind, node.key);
  const open = !collapsed.has(id);
  const clickable = onOpen && node.kind !== 'department';
  return (
    <>
      <tr
        onClick={clickable ? () => onOpen(node) : undefined}
        className={`${clickable ? 'cursor-pointer' : ''} ${depth === 0 ? 'bg-slate-50/70 dark:bg-slate-800/30' : ''} hover:bg-slate-50 dark:hover:bg-slate-800/40`}
      >
        <td className={`py-1.5 pr-3 ${INDENT[Math.min(depth, INDENT.length - 1)]}`}>
          <div className="flex items-center gap-1.5 min-w-0">
            {node.children.length > 0 ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggle(id);
                }}
                aria-label={t('setup.org.toggle', { name: node.name })}
                aria-expanded={open}
                className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400"
              >
                {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            ) : (
              <span className="w-[18px] shrink-0" />
            )}
            <KindBadge kind={node.kind} />
            <span className="font-semibold text-slate-800 dark:text-slate-100 truncate" title={node.name}>
              {node.name}
            </span>
          </div>
        </td>
        <td className="py-1.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 truncate">{node.code || '—'}</td>
        <td className="py-1.5 px-3">{node.kind !== 'department' && <CodeTags codes={node.processes} max={5} />}</td>
        <td className="py-1.5 px-3 text-slate-600 dark:text-slate-300">
          <BudgetCell node={node} />
        </td>
      </tr>
      {open && node.children.map((c) => <TreeRow key={nodeId(c.kind, c.key)} node={c} depth={depth + 1} collapsed={collapsed} onToggle={onToggle} onOpen={onOpen} />)}
    </>
  );
};

/** Department › Team › Part › Unit, folded per level; the stored organisation and the import preview. */
export const OrgTree: React.FC<TreeProps> = ({ nodes, onOpen, emptyText }) => {
  const { t } = useLanguage();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <div className="overflow-x-auto">
      <table className="w-full table-fixed text-left text-xs" aria-label={t('setup.org.viewTree')}>
        <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <tr>
            <th className="py-2 px-3">{t('setup.org.col.name')}</th>
            <th className="py-2 px-3 w-32">{t('setup.org.col.code')}</th>
            <th className="py-2 px-3 w-48">{t('setup.org.col.processes')}</th>
            <th className="py-2 px-3 w-56">{t('setup.org.col.budget')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {nodes.length === 0 ? (
            <EmptyState icon={Network} colSpan={COLUMNS}>
              {emptyText}
            </EmptyState>
          ) : (
            nodes.map((n) => <TreeRow key={nodeId(n.kind, n.key)} node={n} depth={0} collapsed={collapsed} onToggle={toggle} onOpen={onOpen} />)
          )}
        </tbody>
      </table>
    </div>
  );
};
