import React, { useMemo, useState } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { ebomApi, lookupCodes } from '../../../services/ebomApi';
import type { PartsData } from '../../../types/ebom';
import { parseDelimited, stampedFileName } from '../../../utils/csv';
import { ImportDialog, type ImportColumnHelp } from '../../common/ImportDialog';
import { useEbomQuery } from '../useEbom';
import { CODE_IMPORT_TEMPLATE, codeImportErrorRows, codesOf, importLines, previewCodeImport, type CodeImportRow } from './codeImportRows';
import type { SaveRequest } from './partsSave';

const STATUS_STYLE = {
  NEW: 'text-emerald-700 dark:text-emerald-400',
  UPDATE: 'text-blue-600 dark:text-blue-400',
  ERROR: 'text-rose-600 dark:text-rose-400',
} as const;
const TH = 'py-1.5 px-2';

/** One line per row of the file: the code, where it is filed, and what the check found. */
const Preview: React.FC<{ rows: readonly CodeImportRow[]; checkError: string }> = ({ rows, checkError }) => {
  const { t } = useLanguage();
  return (
    <>
      {checkError && <p className="text-rose-600 dark:text-rose-400">{t('importer.checkFailed', { error: checkError })}</p>}
      <table className="w-full table-fixed">
        <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500 text-left dark:text-slate-400">
          <tr>
            <th className={`${TH} w-12`}>{t('importer.colLine')}</th>
            <th className={`${TH} w-28`}>{t('ebomParts.codes.col.code')}</th>
            <th className={`${TH} w-48`}>{t('ebomParts.codes.col.group')}</th>
            <th className={`${TH} w-36`}>{t('ebomParts.codes.col.models')}</th>
            <th className={`${TH} w-20`}>{t('importer.colStatus')}</th>
            <th className={TH}>{t('ebomParts.import.colCheck')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r) => (
            <tr key={r.line}>
              <td className="py-1.5 px-2 font-mono tabular-nums text-slate-500 dark:text-slate-400">{r.line}</td>
              <td className="py-1.5 px-2 font-mono">{r.item || '—'}</td>
              <td className="py-1.5 px-2 truncate" title={[r.category, r.group].filter(Boolean).join(' › ')}>
                {r.group || <span className="text-slate-500 dark:text-slate-400">—</span>}
                {r.category && <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{r.category}</div>}
              </td>
              <td className="py-1.5 px-2 truncate" title={r.models.join(', ')}>{r.models.join(', ') || t('ebomParts.codes.allModels')}</td>
              <td className={`py-1.5 px-2 font-bold ${STATUS_STYLE[r.status]}`}>{t(`importer.status${r.status}`)}</td>
              <td className="py-1.5 px-2 space-y-0.5">
                {r.errors.map((e) => <div key={e} className="text-rose-600 dark:text-rose-400">{e}</div>)}
                {r.warnings.map((w) => <div key={w} className="text-amber-700 dark:text-amber-400">{w}</div>)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
};

const columns = (t: (k: string) => string): ImportColumnHelp[] =>
  CODE_IMPORT_TEMPLATE[0].map((title, i) => ({ title, required: i === 0, values: t(`ebomParts.import.col${i}`) }));

export interface CodeImportProps {
  process: string;
  parts: PartsData | null;
  onSave: (r: SaveRequest) => void;
  onClose: () => void;
}

/**
 * Register the codes of a process from a list (step 1, before the EBOM rows): each code is added to
 * the process and filed in its part group, category and models, in one save.
 */
export const CodeImport: React.FC<CodeImportProps> = ({ process, parts, onSave, onClose }) => {
  const { t } = useLanguage();
  const [text, setText] = useState('');
  const table = useMemo(() => (text.trim() ? parseDelimited(text) : []), [text]);
  const codes = useMemo(() => codesOf(table), [table]);
  const check = useEbomQuery(codes.length ? (token) => lookupCodes(token, codes) : null, codes.join(','));
  const rows = useMemo(() => {
    if (!check.data) return [];
    return previewCodeImport(table, {
      process, t,
      items: new Map(check.data.items.map((i) => [i.item, i])),
      unknown: new Set(check.data.unknown),
      models: new Set((parts?.models ?? []).map((m) => m.model_code)),
      held: new Set((parts?.codes ?? []).filter((c) => c.process_code).map((c) => c.item)),
    });
  }, [table, check.data, process, parts, t]);
  const lines = importLines(rows);
  const added = rows.filter((r) => r.status === 'NEW').length;
  const apply = () => onSave({
    title: t('ebomParts.import.saveTitle', { process }),
    changes: {},
    run: (token, meta) => ebomApi.importCodes(token, process, lines, meta),
    summary: <p>{t('ebomParts.import.summary', { added, updated: lines.length - added })}</p>,
  });
  return (
    <ImportDialog
      title={t('ebomParts.import.title', { process })}
      intro={t('ebomParts.import.intro')}
      template={{ fileName: 'process_codes_template.xlsx', rows: CODE_IMPORT_TEMPLATE }}
      columns={columns(t)}
      notes={<><p>{t('ebomParts.import.noteGroups')}</p><p>{t('ebomParts.import.noteKeep')}</p></>}
      placeholder={'Qcode\tProcess\tModel Production\tCategory\tSub category\nQCAX00001\t' + process + '\tModel A\tDiaphragm\tLower Diaphragm'}
      text={text}
      onText={setText}
      preview={<Preview rows={rows} checkError={check.error ?? ''} />}
      status={check.loading ? t('importer.checkingCodes', { n: codes.length }) : t('ebomParts.import.canImport', { n: lines.length, total: rows.length })}
      errorRows={codeImportErrorRows(table, rows)}
      errorFileName={stampedFileName(`process_codes_errors_${process}`, 'xlsx')}
      applyLabel={t('ebomParts.import.apply', { n: lines.length })}
      canApply={lines.length > 0 && !check.loading && !!check.data}
      onApply={apply}
      onClose={onClose}
    />
  );
};
