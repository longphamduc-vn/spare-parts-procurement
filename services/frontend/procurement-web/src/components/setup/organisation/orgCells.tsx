import React from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import type { OrgLevel } from '../../../services/orgApi';
import { inputClass } from '../../common/Drawer';
import { ProcessPicker } from '../ProcessPicker';
import { ProcessTags } from '../processNames';
import { ancestors, deptOf, effectiveBudget, parentChoices, processChoices, shownProcesses, teamOf, type DraftNode } from './orgDraft';

/** An option's text: the code, then the EMS name when there is one. */
const optionText = (n: DraftNode) => (n.emsName ? `${n.code} · ${n.emsName}` : n.code);

/** Category colours of the levels (tags, not states). */
const LEVEL_STYLE: Record<OrgLevel, string> = {
  PLANT: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  DEPARTMENT: 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300',
  TEAM: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300',
  PART: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300',
  UNIT: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

export const LevelBadge: React.FC<{ level: OrgLevel }> = ({ level }) => {
  const { t } = useLanguage();
  return <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${LEVEL_STYLE[level]}`}>{t(`setup.org.level.${level}`)}</span>;
};

export const smallInput = `${inputClass} !py-1`;

interface CellProps {
  nodes: ReadonlyMap<string, DraftNode>;
  node: DraftNode;
  disabled: boolean;
  onChange: (patch: Partial<DraftNode>) => void;
}

const ghostInput = (hasValue: boolean) =>
  `${smallInput} ${hasValue ? '' : '!border-transparent !bg-transparent hover:!border-slate-300 dark:hover:!border-slate-700 focus:!border-blue-500 focus:!bg-surface dark:focus:!bg-slate-900'}`;

/**
 * Processes by level: a team orders its own from the catalog, a part picks among its team's and a
 * unit among its part's; above team they are its teams', read only.
 */
export const ProcessCell: React.FC<CellProps & { catalog: readonly string[] }> = ({ nodes, node, disabled, onChange, catalog }) => {
  const { t } = useLanguage();
  const { level } = node;
  if (level !== 'TEAM' && level !== 'PART' && level !== 'UNIT') {
    return (
      <div className="opacity-85" title={t('setup.org.col.processes')}>
        <ProcessTags codes={shownProcesses(nodes, node.key)} max={6} />
      </div>
    );
  }
  const choices = processChoices(nodes, node.key, catalog);
  if (level !== 'TEAM' && !choices.length && !node.ownProcesses.length) {
    return <span className="text-slate-500 dark:text-slate-400">{t('setup.org.teamHasNoProcess')}</span>;
  }
  return (
    <ProcessPicker
      value={node.ownProcesses}
      choices={choices}
      ordered={level === 'TEAM'}
      disabled={disabled}
      onChange={(ownProcesses) => onChange({ ownProcesses })}
      label={t('setup.org.processesOf', { code: node.code })}
    />
  );
};

/** The budget a node spends: the parent's (empty), itself, or a node above it. */
export const BudgetCell: React.FC<CellProps> = ({ nodes, node, disabled, onChange }) => {
  const { t } = useLanguage();
  const own = [node.key, ...ancestors(nodes, node.key)].map((k) => nodes.get(k)).filter((n): n is DraftNode => !!n && !!n.code);
  const inherited = node.budgetKey ? '' : effectiveBudget(nodes, node.key);
  return (
    <select
      value={node.budgetKey ?? ''}
      disabled={disabled}
      onChange={(e) => onChange({ budgetKey: e.target.value || null })}
      title={node.budgetKey ? optionText(nodes.get(node.budgetKey) ?? node) : inherited}
      aria-label={t('setup.org.budgetOf', { code: node.code })}
      className={smallInput}
    >
      <option value="">{inherited ? t('setup.org.budgetInherited', { code: inherited }) : '—'}</option>
      {own.map((n) => (
        <option key={n.key} value={n.key}>
          {optionText(n)}
        </option>
      ))}
    </select>
  );
};

/** The EMS code, active, note and who changed it last: plain fields of a node, one cell each. */
export const NodeFields: React.FC<Omit<CellProps, 'nodes'>> = ({ node, disabled, onChange }) => {
  const { t } = useLanguage();
  return (
    <>
      <td className="py-1.5 px-2">
        <input
          value={node.emsCode}
          disabled={disabled}
          onChange={(e) => onChange({ emsCode: e.target.value.trim() })}
          aria-label={t('setup.org.emsCodeOf', { code: node.code })}
          className={`${ghostInput(Boolean(node.emsCode))} font-mono`}
        />
      </td>
      <td className="py-1.5 px-2 text-center">
        <input
          type="checkbox"
          checked={node.isActive}
          disabled={disabled}
          onChange={(e) => onChange({ isActive: e.target.checked })}
          aria-label={t('setup.org.activeOf', { code: node.code })}
        />
      </td>
      <td className="py-1.5 px-2">
        <input
          value={node.note}
          disabled={disabled}
          onChange={(e) => onChange({ note: e.target.value })}
          title={node.note || undefined}
          aria-label={t('setup.org.noteOf', { code: node.code })}
          className={ghostInput(Boolean(node.note))}
        />
      </td>
      <td className="py-1.5 px-2 text-slate-600 dark:text-slate-300">
        <div className="truncate" title={node.updatedBy}>{node.updatedBy || '—'}</div>
        {node.updatedAt && <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">{node.updatedAt.slice(0, 16).replace('T', ' ')}</div>}
      </td>
    </>
  );
};

/** The node one level up, with the department and team it puts the node in; a plant has none. */
export const ParentCell: React.FC<CellProps> = ({ nodes, node, disabled, onChange }) => {
  const { t } = useLanguage();
  if (node.level === 'PLANT') return <span className="text-slate-500 dark:text-slate-400">—</span>;
  const dept = node.level === 'DEPARTMENT' ? undefined : deptOf(nodes, node.key)?.code;
  const team = node.level === 'PART' || node.level === 'UNIT' ? teamOf(nodes, node.key)?.code : undefined;
  const path = [dept && `${t('setup.org.level.DEPARTMENT')} ${dept}`, team && `${t('setup.org.level.TEAM')} ${team}`].filter(Boolean).join(' · ');
  return (
    <>
    <select
      value={node.parentKey ?? ''}
      disabled={disabled}
      onChange={(e) => onChange({ parentKey: e.target.value })}
      title={node.parentKey ? optionText(nodes.get(node.parentKey) ?? node) : undefined}
      aria-label={t('setup.org.parentOf', { code: node.code })}
      className={`${smallInput} font-mono`}
    >
      {parentChoices(nodes, node.key).map((n) => (
        <option key={n.key} value={n.key}>
          {optionText(n)}
        </option>
      ))}
    </select>
    {path && <p className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400 font-mono" title={path}>{path}</p>}
    </>
  );
};
