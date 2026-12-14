import React, { useState } from 'react';
import { Database } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { Tabs } from '../common/Tabs';
import type { StepRunRecord } from '../../types/ops';
import { toTsv, type Tabular } from './stepInspect';
import { CopyButton } from './CopyButton';
import { codeBlock, emptyBox, muted, sectionTitle } from './styles';

type ViewMode = 'table' | 'json';

const Cell: React.FC<{ value: unknown }> = ({ value }) => {
  if (value === null || value === undefined) return <span className="italic text-slate-500 dark:text-slate-400">null</span>;
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return <span title={text}>{text}</span>;
};

const OutputsTable: React.FC<{ data: Tabular }> = ({ data }) => (
  <div className="overflow-auto max-h-80 rounded-lg border border-slate-200 dark:border-slate-800">
    <table className="w-full text-left text-[11px] font-mono">
      <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300">
        <tr>
          <th className="px-2 py-1.5 w-10 text-right">#</th>
          {data.columns.map((col) => <th key={col} className="px-2 py-1.5 whitespace-nowrap">{col}</th>)}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
        {data.rows.map((row, i) => (
          <tr key={i}>
            <td className="px-2 py-1 text-right tabular-nums text-slate-500 dark:text-slate-400">{i + 1}</td>
            {data.columns.map((col) => (
              <td key={col} className="px-2 py-1 max-w-xs truncate"><Cell value={row[col]} /></td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** A step's outputs: as a table when they have that shape, else as JSON. */
export const StepOutputsCard: React.FC<{ step: StepRunRecord; tabular: Tabular | null }> = ({ step, tabular }) => {
  const { t } = useLanguage();
  const [mode, setMode] = useState<ViewMode>('table');
  const hasOutputs = step.outputs !== null && step.outputs !== undefined;
  const json = hasOutputs ? JSON.stringify(step.outputs, null, 2) : '';
  const empty =
    step.status === 'skipped' ? t('ops.outputs.skipped', 'The step was skipped: no outputs.')
      : step.status === 'failed' ? t('ops.outputs.failed', 'The step failed before it gave outputs.')
        : t('ops.outputs.none', 'No outputs recorded for this step.');
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={sectionTitle}><Database className="w-3.5 h-3.5" />{t('ops.outputs.title', 'Outputs')}</span>
        <span className="flex items-center gap-2">
          {tabular && (
            <>
              <span className={muted}>{t('ops.outputs.rows', { count: tabular.rows.length })}</span>
              <Tabs<ViewMode>
                variant="segmented"
                ariaLabel={t('ops.outputs.title', 'Outputs')}
                active={mode}
                onChange={setMode}
                tabs={[{ id: 'table', label: t('ops.outputs.table', 'Table') }, { id: 'json', label: 'JSON' }]}
              />
              <CopyButton text={toTsv(tabular)} title={t('ops.outputs.copyTsvHint', 'Copy the table, to paste into Excel')}
                label={t('ops.outputs.copyTsv', 'Copy for Excel')} />
            </>
          )}
          {hasOutputs && <CopyButton text={json} title={t('ops.outputs.copyJson', 'Copy the outputs as JSON')} />}
        </span>
      </div>
      {!hasOutputs ? (
        <div className={emptyBox}>{empty}</div>
      ) : tabular && mode === 'table' ? (
        <OutputsTable data={tabular} />
      ) : (
        <pre className={codeBlock}>{json}</pre>
      )}
    </section>
  );
};
