import React, { useMemo } from 'react';
import { Binary } from 'lucide-react';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';
import { analyzeEmNos } from '../../../utils/emNoRule';

const SEGMENTS: { chars: string; label: string; example: string }[] = [
  { chars: '1-2', label: 'factory', example: 'HW' },
  { chars: '3', label: 'zone', example: 'B' },
  { chars: '4-6', label: 'groupLine', example: 'MTL' },
  { chars: '7', label: 'floor', example: '2' },
  { chars: '8', label: 'lineHex', example: '1' },
  { chars: '9-10', label: 'machine', example: 'EC' },
  { chars: '11-12', label: 'unit', example: '01' },
  { chars: '13-14', label: 'assembly', example: '01' },
];
const LINE_CHARS = new Set(['7', '8']);

/**
 * How procurement-api reads factory, zone, group line, floor and line from the EM No, checked
 * against the EM No master: how many codes follow the layout and which lines are missing.
 */
export const EmNoRulePanel: React.FC = () => {
  const { t } = useLanguage();
  const { master, lines } = useMasterData();
  const a = useMemo(() => analyzeEmNos(master.emNos, lines.map((l) => l.id)), [master.emNos, lines]);
  const pct = a.total ? Math.round((a.decoded / a.total) * 100) : 0;

  return (
    <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-surface dark:bg-slate-900 text-xs">
      <summary className="cursor-pointer select-none p-3 flex flex-wrap items-center gap-2">
        <Binary className="w-4 h-4 text-indigo-600" />
        <span className="font-bold text-slate-900 dark:text-slate-100">{t('emNo.rule.title')}</span>
        <span className="text-slate-500 dark:text-slate-400">{t('emNo.rule.summary', { decoded: a.decoded, total: a.total, pct })}</span>
      </summary>

      <div className="px-3 pb-3 space-y-3">
        <div className="grid grid-cols-8 gap-1 text-center" aria-label={t('emNo.rule.layout')}>
          {SEGMENTS.map((s) => (
            <div key={s.chars} className={`rounded-lg border p-1.5 ${LINE_CHARS.has(s.chars) ? 'border-indigo-400 bg-indigo-50 dark:bg-indigo-950/40' : 'border-slate-200 dark:border-slate-700'}`}>
              <div className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">{s.example}</div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">{t(`emNo.rule.segment.${s.label}`)}</div>
              <div className="text-[10px] text-slate-500 font-mono dark:text-slate-400">{s.chars}</div>
            </div>
          ))}
        </div>
        <p className="text-slate-600 dark:text-slate-400">{t('emNo.rule.explain')}</p>

        {a.unknownLines.length > 0 && (
          <p className="text-amber-700 dark:text-amber-300">{t('emNo.rule.unknownLines', { lines: a.unknownLines.join(', ') })}</p>
        )}
        {a.undecodable.length > 0 && (
          <p className="text-slate-500 dark:text-slate-400">
            {t('emNo.rule.undecodable', { count: a.undecodable.length })}{' '}
            <span className="font-mono">{a.undecodable.slice(0, 5).join(', ')}</span>
            {a.undecodable.length > 5 && ' …'}
          </p>
        )}

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <div className="font-bold text-slate-700 dark:text-slate-300 mb-1">{t('emNo.rule.groups')}</div>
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
            <div className="font-bold text-slate-700 dark:text-slate-300 mb-1">{t('emNo.rule.machineCodes')}</div>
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
