import React, { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { CopyButton } from './CopyButton';
import { codeBlock, emptyBox, iconButton, input, muted } from './styles';

const LEVELS = ['ALL', 'INFO', 'WARN', 'ERROR', 'DEBUG'] as const;
type Level = (typeof LEVELS)[number];

/** Colour of a log line by its tag (palette pairs for light and dark). */
export function logLineClass(line: string): string {
  if (line.includes('[ERROR]') || line.includes('[FATAL]') || line.includes('FAILED')) return 'text-rose-700 dark:text-rose-400';
  if (line.includes('[WARN]')) return 'text-amber-700 dark:text-amber-400';
  if (line.includes('[WIRE:') || line.includes('[WIRE: ')) return 'text-blue-700 dark:text-blue-300';
  if (line.includes('[STEP:') || line.includes('[STEP: ')) return 'text-cyan-700 dark:text-cyan-300';
  if (line.includes('[DEBUG]')) return 'text-violet-700 dark:text-violet-300';
  return '';
}

/** Lines of `logs` at `level` (ALL: every one) that contain `search`, case ignored. */
export function filterLogLines(logs: string, level: Level, search: string): string[] {
  const needle = search.trim().toLowerCase();
  return logs
    .split('\n')
    .filter((l) => l.trim() !== '')
    .filter((l) => level === 'ALL' || l.includes(`[${level}]`))
    .filter((l) => !needle || l.toLowerCase().includes(needle));
}

/** The run's whole execution log, with a level filter, a search, copy and download. */
export const LogConsole: React.FC<{ logs: string; runId: string }> = ({ logs, runId }) => {
  const { t } = useLanguage();
  const [level, setLevel] = useState<Level>('ALL');
  const [search, setSearch] = useState('');
  const lines = useMemo(() => filterLogLines(logs, level, search), [logs, level, search]);

  const download = () => {
    const url = URL.createObjectURL(new Blob([logs], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${runId}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <select value={level} onChange={(e) => setLevel(e.target.value as Level)} className={input}
          aria-label={t('ops.log.level', 'Level')}>
          {LEVELS.map((l) => <option key={l} value={l}>{l === 'ALL' ? t('ops.log.allLevels', 'All levels') : l}</option>)}
        </select>
        <label className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} className={`${input} pl-7 w-56`}
            placeholder={t('ops.log.search', 'Find in the log')} />
        </label>
        <span className={`${muted} ml-auto`}>{t('ops.log.count', { shown: lines.length })}</span>
        <CopyButton text={logs} title={t('ops.log.copy', 'Copy the whole log')} />
        <button type="button" onClick={download} className={iconButton} title={t('ops.log.download', 'Download the log file')}
          aria-label={t('ops.log.download', 'Download the log file')} disabled={!logs}>
          <Download className="w-3.5 h-3.5" />
        </button>
      </div>
      {lines.length === 0 ? (
        <div className={emptyBox}>
          {logs.trim() === '' ? t('ops.log.empty', 'No log for this run (not written yet, or deleted).') : t('ops.log.noMatch', 'No line matches the filter.')}
        </div>
      ) : (
        <div className={`${codeBlock} max-h-[28rem] space-y-0.5`}>
          {lines.map((line, i) => <div key={i} className={logLineClass(line)}>{line}</div>)}
        </div>
      )}
    </div>
  );
};
