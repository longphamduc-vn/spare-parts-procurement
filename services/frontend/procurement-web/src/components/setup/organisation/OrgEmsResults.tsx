import React from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { ORG_LEVELS, type OrgLevel } from '../../../services/orgApi';
import { inputClass } from '../../common/Drawer';
import { useProcessName } from '../processNames';
import type { DraftNode } from './orgDraft';
import { parentOf, parentOptions, type PickRow } from './emsRows';

const cellInput = `${inputClass} !py-1`;

interface RowProps {
  row: PickRow;
  rows: readonly PickRow[];
  nodes: ReadonlyMap<string, DraftNode>;
  fallback: DraftNode | undefined;
  onChange: (patch: Partial<PickRow>) => void;
}

/** One department: tick, code, name, then its level and parent (both editable), processes and note. */
const ResultRow: React.FC<RowProps> = ({ row, rows, nodes, fallback, onChange }) => {
  const { t } = useLanguage();
  const nameOf = useProcessName();
  const locked = row.note === 'IN_TREE';
  const parent = parentOf(row, fallback);
  const missing = row.selected && row.level !== 'PLANT' && !parent;
  const options = parentOptions(row.level, nodes, rows);
  return (
    <tr className={locked ? 'text-slate-500 dark:text-slate-400' : ''}>
      <td className="py-1.5">
        <input type="checkbox" checked={row.selected} disabled={locked} onChange={(e) => onChange({ selected: e.target.checked })} aria-label={t('setup.org.ems.pick', { code: row.code })} />
      </td>
      <td className="py-1.5 font-mono tabular-nums">{row.code}</td>
      <td className="py-1.5 pr-2 truncate" title={row.name}>{row.name}</td>
      <td className="py-1.5 pr-2">
        <select value={row.level} disabled={locked} onChange={(e) => onChange({ level: e.target.value as OrgLevel, parentCode: '' })} aria-label={t('setup.org.ems.levelOf', { code: row.code })} className={cellInput}>
          {ORG_LEVELS.map((l) => (
            <option key={l} value={l}>{t(`setup.org.level.${l}`)}</option>
          ))}
        </select>
      </td>
      <td className="py-1.5 pr-2">
        {row.level === 'PLANT' ? (
          <span className="text-slate-500 dark:text-slate-400">—</span>
        ) : (
          <select
            value={parent}
            disabled={locked}
            onChange={(e) => onChange({ parentCode: e.target.value })}
            aria-label={t('setup.org.ems.parentOf', { code: row.code })}
            aria-invalid={missing}
            className={`${cellInput} font-mono ${missing ? '!border-rose-500' : ''}`}
          >
            <option value="">{t('setup.org.ems.pickParent')}</option>
            {options.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        )}
      </td>
      <td className="py-1.5 pr-2 truncate" title={row.processes.map(nameOf).join(', ')}>{row.processes.map(nameOf).join(', ') || '—'}</td>
      <td className="py-1.5">{row.note ? t(`setup.org.ems.note.${row.note}`) : t('setup.org.ems.note.OK')}</td>
    </tr>
  );
};

/** The classified search results, every row editable before it joins the tree. */
export const OrgEmsResults: React.FC<{
  rows: readonly PickRow[];
  nodes: ReadonlyMap<string, DraftNode>;
  fallback: DraftNode | undefined;
  onChange: (code: string, patch: Partial<PickRow>) => void;
}> = ({ rows, nodes, fallback, onChange }) => {
  const { t } = useLanguage();
  if (!rows.length) return <p className="py-10 text-center text-slate-500 dark:text-slate-400">{t('setup.org.ems.none')}</p>;
  return (
    <table className="w-full table-fixed text-left text-xs">
      <thead className="sticky top-0 bg-surface dark:bg-slate-900 text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
        <tr>
          <th className="py-2 w-8" />
          <th className="py-2 w-20">{t('setup.org.col.code')}</th>
          <th className="py-2">{t('setup.org.col.name')}</th>
          <th className="py-2 w-28">{t('setup.org.col.level')}</th>
          <th className="py-2 w-32">{t('setup.org.col.parent')}</th>
          <th className="py-2 w-28">{t('setup.org.col.processes')}</th>
          <th className="py-2 w-44">{t('setup.org.ems.status')}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {rows.map((r) => (
          <ResultRow key={r.code} row={r} rows={rows} nodes={nodes} fallback={fallback} onChange={(patch) => onChange(r.code, patch)} />
        ))}
      </tbody>
    </table>
  );
};
