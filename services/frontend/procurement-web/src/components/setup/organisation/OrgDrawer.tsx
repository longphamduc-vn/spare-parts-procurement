import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../common/Toast';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import { ChipMultiSelect } from '../../views/settings/masterUi';
import { ProcessTags } from '../processNames';
import type { BudgetChange } from '../../../services/masterApi';
import type { ProcessConfig } from '../../../types/masterData';
import { KindBadge } from './orgUi';
import type { OrgNode, OrgRow } from './orgModel';

export interface OrgDrawerProps {
  row: OrgRow;
  /** The entry's own processes, edited here: a unit's, or a part's with no unit. Undefined when they come from below. */
  ownProcesses?: readonly string[];
  processOptions: readonly ProcessConfig[];
  canEditBudget: boolean;
  canEditProcesses: boolean;
  /** Each returns an error text, or null when saved. */
  onSaveBudget: (change: BudgetChange) => Promise<string | null>;
  onSaveProcesses: (processes: string[]) => Promise<string | null>;
  lookups: OrgLookups;
  onClose: () => void;
}

export interface OrgLookups {
  /** What the entry may belong to, picked when it belongs to nothing yet. */
  parentOptions: readonly { value: string; label: string }[];
  saveParent: (parent: string) => Promise<string | null>;
  /** The name of a department code ('' when unknown), filled in for a typed Budget Team code. */
  departmentName: (code: string) => Promise<string>;
}

/** Where the entry belongs: a pick list when it belongs to nothing yet and may be edited, else the text. */
const ParentField: React.FC<{ parent: string; canPick: boolean; value: string; onChange: (v: string) => void; options: OrgLookups['parentOptions'] }> = ({
  parent, canPick, value, onChange, options,
}) => {
  const { t } = useLanguage();
  if (!canPick) return <Field label={t('setup.org.col.parent')}>{parent || '—'}</Field>;
  return (
    <label>
      <span className={labelClass}>{t('setup.org.col.parent')}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="">{t('setup.org.pickParent')}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
};

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <span className={labelClass}>{label}</span>
    <div className="text-xs text-slate-700 dark:text-slate-200">{children}</div>
  </div>
);

const SECTION = 'space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800';
const NOTE = 'text-[11px] text-slate-500 dark:text-slate-400';

const BudgetSection: React.FC<{
  node: OrgNode;
  draft: { code: string; name: string };
  onChange: (draft: { code: string; name: string }) => void;
  canEdit: boolean;
  departmentName: (code: string) => Promise<string>;
}> = ({ node, draft, onChange, canEdit, departmentName }) => {
  const { t } = useLanguage();
  const [looking, setLooking] = useState(false);
  const lookUp = async () => {
    if (!draft.code.trim() || draft.code.trim() === node.budgetCode) return;
    setLooking(true);
    // A failed lookup leaves the name to type by hand; the save reports real errors.
    const name = await departmentName(draft.code).catch(() => '');
    setLooking(false);
    if (name) onChange({ ...draft, name });
  };
  const differs = !!node.emsBudgetCode && !!draft.code.trim() && draft.code.trim() !== node.emsBudgetCode;
  return (
    <section className={SECTION}>
      <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">{t('setup.org.budgetTeam')}</h4>
      <div className="grid grid-cols-2 gap-3">
        <label>
          <span className={labelClass}>{t('setup.org.budgetCode')}</span>
          <input
            value={draft.code}
            onChange={(e) => onChange({ ...draft, code: e.target.value })}
            onBlur={() => void lookUp()}
            disabled={!canEdit}
            className={`${inputClass} font-mono`}
          />
        </label>
        <label>
          <span className={labelClass}>{t('setup.org.budgetName')}</span>
          <input
            value={draft.name}
            onChange={(e) => onChange({ ...draft, name: e.target.value })}
            disabled={!canEdit || looking}
            placeholder={looking ? t('setup.org.budgetLooking') : undefined}
            className={inputClass}
          />
        </label>
      </div>
      <p className={NOTE}>{t('setup.org.emsBudget', { ems: [node.emsBudgetCode, node.emsBudgetName].filter(Boolean).join(' · ') || '—' })}</p>
      {differs && (
        <p role="status" className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-400">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {t('setup.org.budgetDiffersHint', { ems: node.emsBudgetName || node.emsBudgetCode })}
        </p>
      )}
      {!canEdit && <p className={NOTE}>{t('setup.org.budgetAdminOnly')}</p>}
    </section>
  );
};

const ProcessSection: React.FC<{
  node: OrgNode;
  own: boolean;
  value: string[];
  onChange: (next: string[]) => void;
  options: readonly ProcessConfig[];
  canEdit: boolean;
}> = ({ node, own, value, onChange, options, canEdit }) => {
  const { t } = useLanguage();
  return (
    <section className={SECTION}>
      <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">{t('setup.org.col.processes')}</h4>
      {own ? (
        <ChipMultiSelect
          label={t('setup.org.col.processes')}
          options={options.filter((p) => p.active || value.includes(p.code)).map((p) => ({ value: p.code, label: p.name }))}
          value={value}
          onChange={onChange}
          disabled={!canEdit}
        />
      ) : (
        <>
          <ProcessTags codes={node.processes} max={20} />
          <p className={NOTE}>{t('setup.org.processesDerived')}</p>
        </>
      )}
    </section>
  );
};

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v) => b.includes(v));

/** A team, part or unit: where it sits, its Budget Team (ADMIN) and its own processes (a unit, a part with no unit). */
export const OrgDrawer: React.FC<OrgDrawerProps> = (props) => {
  const { row, ownProcesses, processOptions, canEditBudget, canEditProcesses, onSaveBudget, onSaveProcesses, lookups, onClose } = props;
  const { t } = useLanguage();
  const notify = useToast();
  const { node, parent } = row;
  const [budget, setBudget] = useState({ code: node.budgetCode, name: node.budgetName });
  const [processes, setProcesses] = useState<string[]>([...(ownProcesses ?? [])]);
  const [newParent, setNewParent] = useState('');
  const canPickParent = !parent && canEditProcesses && lookups.parentOptions.length > 0;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const budgetChanged = budget.code.trim() !== node.budgetCode || budget.name.trim() !== node.budgetName;
  const processesChanged = !!ownProcesses && !sameList(processes, ownProcesses);

  const save = async () => {
    setSaving(true);
    setError(null);
    let failed: string | null = null;
    if (newParent) failed = await lookups.saveParent(newParent);
    if (!failed && budgetChanged && canEditBudget) failed = await onSaveBudget({ budget_code: budget.code.trim(), budget_name: budget.name.trim() });
    if (!failed && processesChanged) failed = await onSaveProcesses(processes);
    setSaving(false);
    if (failed) return setError(failed);
    notify(t('setup.org.saved', { name: node.name }));
    onClose();
  };

  const footer = (canEditBudget || canPickParent || (ownProcesses && canEditProcesses)) && (
    <div className="flex justify-end gap-2">
      <button type="button" onClick={onClose} className={buttonClass.secondary}>
        {t('common.cancel')}
      </button>
      <button type="button" onClick={() => void save()} disabled={saving || (!budgetChanged && !processesChanged && !newParent)} className={buttonClass.primary}>
        {t('common.save')}
      </button>
    </div>
  );

  return (
    <Drawer open onClose={onClose} title={<span className="inline-flex items-center gap-2"><KindBadge kind={node.kind} /> {node.name}</span>} subtitle={node.code} footer={footer || undefined}>
      <div className="space-y-4">
        {error && <p role="alert" className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs">{error}</p>}
        <div className="grid grid-cols-2 gap-3">
          <ParentField parent={parent} canPick={canPickParent} value={newParent} onChange={setNewParent} options={lookups.parentOptions} />
          <Field label={t('setup.org.emsDepartment')}>{node.emsName || t('setup.org.chip.notInEms')}</Field>
        </div>
        <BudgetSection node={node} draft={budget} onChange={setBudget} canEdit={canEditBudget} departmentName={lookups.departmentName} />
        <ProcessSection node={node} own={!!ownProcesses} value={processes} onChange={setProcesses} options={processOptions} canEdit={canEditProcesses} />
      </div>
    </Drawer>
  );
};
