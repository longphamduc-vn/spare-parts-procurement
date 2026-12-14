import { useState } from 'react';
import { Check, Code2, Copy, Database, FileSpreadsheet, Table as TableIcon } from 'lucide-react';
import type { StepRunRecord } from '../../types';
import { toTsv, type Tabular } from './stepInspect';
import { useCopied } from './useCopied';

/** A step's outputs, as a table when they have that shape, else as JSON. */
interface StepOutputsCardProps {
  step: StepRunRecord;
  tabularData: Tabular | null;
  isSkipped: boolean;
  isFailedStep: boolean;
}

export function StepOutputsCard({ step, tabularData, isSkipped, isFailedStep }: StepOutputsCardProps) {
  const [viewMode, setViewMode] = useState<'table' | 'json'>('table');
  const tsvCopy = useCopied();
  const outputsCopy = useCopied();
  return (
    <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between pb-2.5 border-b border-slate-800 text-xs">
          <span className="font-bold text-emerald-400 flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5" />
            Step Execution Outputs
          </span>
          <div className="flex items-center gap-2">
            {tabularData && (
              <div className="flex items-center bg-slate-900 p-0.5 rounded border border-slate-800">
                <button
                  onClick={() => setViewMode('table')}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1 ${
                    viewMode === 'table' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="View outputs as Table"
                >
                  <TableIcon className="w-3 h-3" /> Table
                </button>
                <button
                  onClick={() => setViewMode('json')}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1 ${
                    viewMode === 'json' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title="View outputs as Raw JSON"
                >
                  <Code2 className="w-3 h-3" /> JSON
                </button>
              </div>
            )}
            {step.outputs && (
              <span className="px-1.5 py-0.2 bg-emerald-500/20 text-emerald-300 rounded font-mono text-[10px] font-bold">
                {tabularData
                  ? `${tabularData.rows.length} rows`
                  : Array.isArray(step.outputs)
                  ? `${step.outputs.length} rows`
                  : typeof step.outputs === 'object'
                  ? `${Object.keys(step.outputs).length} keys`
                  : 'Result'}
              </span>
            )}
            {tabularData && (
              <button
                onClick={() => tsvCopy.copy(toTsv(tabularData))}
                className="px-2 py-1 bg-emerald-950/60 border border-emerald-800/80 hover:bg-emerald-900/60 text-emerald-300 rounded text-[11px] font-semibold flex items-center gap-1 transition shadow-sm"
                title="Copy table to clipboard for pasting into Excel / Google Sheets"
              >
                {tsvCopy.copied ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span>Copied TSV!</span>
                  </>
                ) : (
                  <>
                    <FileSpreadsheet className="w-3 h-3 text-emerald-400" />
                    <span>Copy for Excel</span>
                  </>
                )}
              </button>
            )}
            {step.outputs && (
              <button
                onClick={() => outputsCopy.copy(JSON.stringify(step.outputs, null, 2))}
                className="text-slate-400 hover:text-slate-200 text-xs p-1"
                title="Copy step outputs JSON"
              >
                {outputsCopy.copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
        </div>

        <div className="mt-2.5">
          {step.outputs ? (
            viewMode === 'table' && tabularData ? (
              <div className="overflow-x-auto border border-slate-800 rounded-lg bg-slate-900 max-h-80 custom-scrollbar">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-950 border-b border-slate-800 text-[10px] font-semibold text-slate-400 font-mono sticky top-0">
                    <tr>
                      <th className="px-2.5 py-1.5 text-slate-500 w-10 text-center">#</th>
                      {tabularData.columns.map((col) => (
                        <th key={col} className="px-2.5 py-1.5 whitespace-nowrap text-emerald-400">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
                    {tabularData.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-slate-800/40 transition">
                        <td className="px-2.5 py-1.5 text-slate-600 text-center font-mono text-[10px]">
                          {rIdx + 1}
                        </td>
                        {tabularData.columns.map((col) => {
                          const val = row[col];
                          const isObj = val !== null && typeof val === 'object';
                          return (
                            <td key={col} className="px-2.5 py-1.5 text-slate-200 max-w-xs truncate">
                              {isObj ? (
                                <span className="text-amber-300 font-mono text-[10px] bg-amber-950/30 px-1 py-0.5 rounded border border-amber-900/50">
                                  {JSON.stringify(val)}
                                </span>
                              ) : val === null || val === undefined ? (
                                <span className="text-slate-600 italic">null</span>
                              ) : (
                                <span title={String(val)}>{String(val)}</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <pre className="p-3 bg-slate-900 rounded-lg border border-slate-800 font-mono text-[11px] text-emerald-300 overflow-x-auto custom-scrollbar max-h-80 whitespace-pre-wrap">
                {JSON.stringify(step.outputs, null, 2)}
              </pre>
            )
          ) : (
            <div className="p-6 bg-slate-900/50 rounded-lg border border-slate-800/80 text-center text-slate-500 text-xs font-sans">
              {isSkipped
                ? 'Step was skipped; no output produced.'
                : isFailedStep
                ? 'Step failed before generating outputs.'
                : 'No direct JSON output recorded for this step.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
