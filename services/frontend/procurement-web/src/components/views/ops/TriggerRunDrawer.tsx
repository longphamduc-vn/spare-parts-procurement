import React, { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { opsApi } from '../../../services/opsApi';
import type { StartedRun, WorkflowSummary } from '../../../types/ops';
import { Drawer, buttonClass, inputClass, labelClass } from '../../common/Drawer';
import { formValuesOf, inputsFromForm } from '../../ops/runInputs';
import { muted } from '../../ops/styles';
import { useOpsAction } from './useOpsAction';

interface TriggerRunDrawerProps {
  /** The workflow to start; null closes the drawer. */
  workflow: WorkflowSummary | null;
  onClose: () => void;
  onStarted: (run: StartedRun) => void;
}

/** A key per opened form: a double click starts the run once (ops-workflow keeps the key). */
const newKey = () => `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

interface InputFieldsProps {
  workflow: WorkflowSummary;
  values: Record<string, string>;
  problem: string;
  onChange: (name: string, value: string) => void;
}

/** One field per input, with its type and description. */
const InputFields: React.FC<InputFieldsProps> = ({ workflow, values, problem, onChange }) => {
  const { t } = useLanguage();
  const inputs = Object.entries(workflow.inputs ?? {});
  return (
    <div className="space-y-4 text-xs">
      {inputs.length === 0 && <p className={muted}>{t('ops.trigger.noInputs', 'This workflow takes no inputs.')}</p>}
      {inputs.map(([name, schema]) => (
        <label key={name} className="block">
          <span className={labelClass}>{name} · {schema.type}{schema.required ? ' *' : ''}</span>
          <textarea
            rows={schema.type === 'list' || schema.type === 'object' ? 4 : 1}
            value={values[name] ?? ''}
            onChange={(e) => onChange(name, e.target.value)}
            className={`${inputClass} font-mono`}
          />
          {schema.description && <span className={`${muted} block mt-1`}>{schema.description}</span>}
        </label>
      ))}
      {inputs.some(([, s]) => s.type === 'list') && <p className={muted}>{t('ops.trigger.listHint', 'A list: one value per line, or separated by commas.')}</p>}
      {problem && <p role="alert" className="text-rose-700 dark:text-rose-300">{problem}</p>}
    </div>
  );
};

/** Start a workflow run: one field per input, typed by its schema. */
export const TriggerRunDrawer: React.FC<TriggerRunDrawerProps> = ({ workflow, onClose, onStarted }) => {
  const { t } = useLanguage();
  const { busy, act } = useOpsAction();
  const [values, setValues] = useState<Record<string, string>>({});
  const [key, setKey] = useState(newKey);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    setValues(formValuesOf(workflow ?? undefined));
    setKey(newKey());
    setProblem('');
  }, [workflow]);

  if (!workflow) return null;
  const submit = async () => {
    const parsed = inputsFromForm(workflow, values);
    if ('missing' in parsed) return setProblem(t('ops.trigger.missing', { name: parsed.missing }));
    if ('invalid' in parsed) return setProblem(t('ops.trigger.invalid', { name: parsed.invalid }));
    setProblem('');
    const run = await act('start', (token) => opsApi.start(token, workflow.name, parsed.inputs, key), {
      done: (r) => t('ops.trigger.started', { run: r.run_id }),
    });
    if (run) onStarted(run);
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={t('ops.trigger.title', { workflow: workflow.name })}
      subtitle={workflow.description ?? undefined}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className={buttonClass.secondary}>{t('ops.trigger.close', 'Close')}</button>
          <button type="button" onClick={submit} disabled={busy !== null} className={buttonClass.primary}>
            <Play className="w-3.5 h-3.5" />{busy ? t('ops.trigger.starting', 'Starting…') : t('ops.trigger.start', 'Start run')}
          </button>
        </div>
      }
    >
      <InputFields workflow={workflow} values={values} problem={problem}
        onChange={(name, value) => setValues((v) => ({ ...v, [name]: value }))} />
    </Drawer>
  );
};
