import React, { useMemo } from 'react';
import { Binary } from 'lucide-react';
import { useMasterData } from '../../../context/MasterDataContext';
import { useToast } from '../../common/Toast';
import { buttonClass } from '../../common/Drawer';
import { analyzeEmNos, decodeEmNo } from '../../../utils/emNoRule';

const SEGMENTS: { chars: string; label: string; example: string }[] = [
  { chars: '1-2', label: 'Factory', example: 'FA' },
  { chars: '3', label: 'Shop', example: 'B' },
  { chars: '4-6', label: 'Equipment group', example: 'MTL' },
  { chars: '7-8', label: 'Line (group + hex no.)', example: '2A' },
  { chars: '9-10', label: 'Machine', example: 'DS' },
  { chars: '11-12', label: 'Unit', example: '01' },
  { chars: '13-14', label: 'Assembly', example: '01' },
];

/**
 * How the line is read from the EM No, checked against the EM No master:
 * how many codes follow the rule and which records name another line.
 */
export const EmNoRulePanel: React.FC<{ canEdit?: boolean }> = ({ canEdit = false }) => {
  const { master, lines, saveEmNos } = useMasterData();
  const notify = useToast();
  const a = useMemo(() => analyzeEmNos(master.emNos, lines.map((l) => l.id)), [master.emNos, lines]);

  // Mismatches that can be fixed: the rule's line exists and runs the record's process.
  const fixable = a.mismatches.filter((m) => {
    const line = lines.find((l) => l.id === m.byRule);
    const rec = master.emNos.find((r) => r.emNo === m.emNo);
    return line && rec && line.processes.includes(rec.process);
  });
  const fixAll = () => {
    const byEm = new Map(fixable.map((m) => [m.emNo, m.byRule]));
    saveEmNos(
      master.emNos
        .filter((r) => byEm.has(r.emNo))
        .map((r) => ({ ...r, line: byEm.get(r.emNo)!, lineHex: decodeEmNo(r.emNo)?.lineHex ?? r.lineHex })),
    );
    notify(`Line corrected on ${byEm.size} EM Nos`);
  };
  const pct = (n: number) => (a.total ? Math.round((n / a.total) * 100) : 0);

  return (
    <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 text-xs">
      <summary className="cursor-pointer select-none p-3 flex flex-wrap items-center gap-2">
        <Binary className="w-4 h-4 text-indigo-600" />
        <span className="font-bold text-slate-900 dark:text-slate-100">EM No → line rule</span>
        <span className="text-slate-500 dark:text-slate-400">
          {a.decoded}/{a.total} follow the rule ({pct(a.decoded)}%) · {a.matching} on the right line
          {a.mismatches.length > 0 && <span className="text-rose-600 font-semibold"> · {a.mismatches.length} on another line</span>}
        </span>
      </summary>

      <div className="px-3 pb-3 space-y-3">
        <div className="grid grid-cols-7 gap-1 text-center" aria-label="EM No layout">
          {SEGMENTS.map((s) => (
            <div key={s.chars} className={`rounded-lg border p-1.5 ${s.chars === '7-8' ? 'border-indigo-400 bg-indigo-50 dark:bg-indigo-950/40' : 'border-slate-200 dark:border-slate-700'}`}>
              <div className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">{s.example}</div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">{s.label}</div>
              <div className="text-[10px] text-slate-500 font-mono dark:text-slate-400">{s.chars}</div>
            </div>
          ))}
        </div>
        <p className="text-slate-600 dark:text-slate-400">
          Line = <b>Line #</b> + character 7 + character 8 read as a hex number with two digits: <span className="font-mono">21</span> → Line #201,{' '}
          <span className="font-mono">27</span> → Line #207, <span className="font-mono">2A</span> → Line #210, <span className="font-mono">63</span> → Line #603.
          New EM Nos get their line from it, and an EM No saved on another line is refused.
        </p>

        {a.mismatches.length > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-rose-600">Recorded on another line than the code says</span>
              {canEdit && fixable.length > 0 && (
                <button type="button" onClick={fixAll} className={buttonClass.secondary}>
                  Set the line from the code ({fixable.length})
                </button>
              )}
            </div>
            <table className="w-full">
              <thead className="text-[10px] uppercase text-slate-500 text-left dark:text-slate-400">
                <tr><th className="py-1">EM No</th><th>Recorded</th><th>By the code</th></tr>
              </thead>
              <tbody>
                {a.mismatches.slice(0, 10).map((m) => (
                  <tr key={m.emNo} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-1 font-mono">{m.emNo}</td>
                    <td>{m.recorded}</td>
                    <td className="font-semibold">{m.byRule}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {a.mismatches.length > 10 && <p className="text-slate-500 dark:text-slate-400">…and {a.mismatches.length - 10} more</p>}
          </div>
        )}

        {a.unknownLines.length > 0 && (
          <p className="text-amber-700 dark:text-amber-300">
            Lines in the codes but not in Settings › Lines: {a.unknownLines.join(', ')}
          </p>
        )}
        {a.undecodable.length > 0 && (
          <p className="text-slate-500 dark:text-slate-400">
            Not in the layout ({a.undecodable.length}): <span className="font-mono">{a.undecodable.slice(0, 5).join(', ')}</span>
            {a.undecodable.length > 5 && ' …'}
          </p>
        )}

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <div className="font-bold text-slate-700 dark:text-slate-300 mb-1">Equipment groups (4-6)</div>
            <table className="w-full">
              <tbody>
                {a.groups.map((g) => (
                  <tr key={g.group} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-1 font-mono font-bold">{g.group}</td>
                    <td>{g.processes.join(', ')}</td>
                    <td className="text-right text-slate-500 dark:text-slate-400">{g.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <div className="font-bold text-slate-700 dark:text-slate-300 mb-1">Machine codes (9-10)</div>
            <table className="w-full">
              <tbody>
                {a.machineCodes.slice(0, 12).map((m) => (
                  <tr key={m.code} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-1 font-mono font-bold">{m.code}</td>
                    <td>{m.machines.join(', ')}</td>
                    <td className="text-slate-500 dark:text-slate-400">{m.processes.join(', ')}</td>
                    <td className="text-right text-slate-500 dark:text-slate-400">{m.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </details>
  );
};
