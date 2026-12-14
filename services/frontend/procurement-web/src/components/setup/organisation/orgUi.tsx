import React from 'react';
import { AlertTriangle, ListTree, Rows3 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { budgetDiffers, type OrgKind, type OrgNode } from './orgModel';

/** Category colours of the levels (tags, not states). */
const KIND_STYLE: Record<OrgKind, string> = {
  department: 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300',
  team: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300',
  part: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300',
  unit: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

export const KindBadge: React.FC<{ kind: OrgKind }> = ({ kind }) => {
  const { t } = useLanguage();
  return (
    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${KIND_STYLE[kind]}`}>{t(`setup.org.kind.${kind}`, kind)}</span>
  );
};

/** Budget Team of an entry; an amber mark when it is not the EMS budget department. */
export const BudgetCell: React.FC<{ node: OrgNode }> = ({ node }) => {
  const { t } = useLanguage();
  if (node.kind === 'department') return null;
  const shown = node.budgetName || node.budgetCode;
  const differs = budgetDiffers(node);
  return (
    <span className="inline-flex items-center gap-1 min-w-0" title={shown}>
      <span className="truncate">{shown || '—'}</span>
      {differs && (
        <span title={t('setup.org.budgetDiffersHint', { ems: node.emsBudgetName || node.emsBudgetCode })} className="shrink-0">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" aria-label={t('setup.org.chip.budgetDiffers')} />
        </span>
      )}
    </span>
  );
};

export type OrgView = 'table' | 'tree';

/** Table or tree, as Part lookup's table / images toggle. */
export const OrgViewSwitch: React.FC<{ value: OrgView; onChange: (v: OrgView) => void }> = ({ value, onChange }) => {
  const { t } = useLanguage();
  const options = [
    ['table', Rows3, t('setup.org.viewTable')],
    ['tree', ListTree, t('setup.org.viewTree')],
  ] as const;
  return (
    <span className="ml-auto inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5" role="group" aria-label={t('setup.org.view')}>
      {options.map(([id, Icon, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold ${value === id ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'}`}
        >
          <Icon className="w-3.5 h-3.5" /> {label}
        </button>
      ))}
    </span>
  );
};
