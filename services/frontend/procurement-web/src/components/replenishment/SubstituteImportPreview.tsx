import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import type { Translate } from '../../i18n/translate';
import { errorRowsTable } from '../../utils/importErrors';
import { SUBSTITUTE_TEMPLATE, type SubstituteImportGroup } from '../../utils/substitutes';
import type { ImportColumnHelp } from '../common/ImportDialog';

const STATUS_STYLE = {
  NEW: 'text-emerald-700 dark:text-emerald-400',
  UPDATE: 'text-blue-600 dark:text-blue-400',
  ERROR: 'text-rose-600 dark:text-rose-400',
} as const;

/** The columns of a substitute list file, with what each takes (Suggestions and EBOM › Parts). */
export const substituteImportColumns = (t: Translate): ImportColumnHelp[] =>
  SUBSTITUTE_TEMPLATE[0].map((title, i) => ({ title, required: i < 2, values: t(`substituteImport.col${i}`) }));

/** The rows of the file that have errors, to download, fix and import again. */
export function substituteErrorRows(table: readonly (readonly string[])[], preview: readonly SubstituteImportGroup[]): string[][] {
  const byLine = new Map<number, string[]>();
  preview.filter((g) => g.errors.length).forEach((g) => g.lines.forEach((l) => byLine.set(l, g.errors)));
  // The long layout has a header row (a group column); the wide one is codes only, unless titled "Q-Code 1, …".
  const hasHeader = preview.length > 0 && preview[0].line > 1;
  return errorRowsTable(table, byLine, hasHeader);
}

/** One line per group read from the file: new, extending a group, or refused with its errors. */
export const SubstituteImportPreview: React.FC<{ preview: readonly SubstituteImportGroup[]; checkError?: string | null }> = ({ preview, checkError }) => {
  const { t } = useLanguage();
  return (
    <>
      {checkError && <p className="text-rose-600 dark:text-rose-400">{t('importer.checkFailed', { error: checkError })}</p>}
      <table className="w-full">
        <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500 text-left dark:text-slate-400">
          <tr>
            <th className="py-1.5 px-2 w-12">{t('importer.colLine')}</th>
            <th className="py-1.5 px-2 w-36">{t('substituteImport.colGroup')}</th>
            <th className="py-1.5 px-2 w-24">{t('importer.colStatus')}</th>
            <th className="py-1.5 px-2">{t('substituteImport.colCodes')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {preview.map((g) => (
            <tr key={g.line}>
              <td className="py-1.5 px-2 font-mono tabular-nums text-slate-500 dark:text-slate-400">{g.line}</td>
              <td className="py-1.5 px-2 font-semibold truncate max-w-[140px]" title={g.name}>
                {g.name}
              </td>
              <td className={`py-1.5 px-2 font-bold ${STATUS_STYLE[g.status]}`}>{t(`importer.status${g.status}`)}</td>
              <td className="py-1.5 px-2 space-y-0.5">
                <div className="font-mono">{g.codes.map((c) => (c === g.primaryCode ? `${c}★` : c)).join(g.direction === 'ONE_WAY' ? ' → ' : ' ⇄ ')}</div>
                {g.errors.map((e) => (
                  <div key={e} className="text-rose-600 dark:text-rose-400">
                    {e}
                  </div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
};
