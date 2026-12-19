import React, { useMemo, useState } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { parseDelimited, stampedFileName } from '../../../utils/csv';
import { errorRowsTable } from '../../../utils/importErrors';
import { ORG_LEVELS } from '../../../services/orgApi';
import { ImportDialog, type ImportColumnHelp } from '../../common/ImportDialog';
import type { Draft } from './orgDraft';
import { IMPORT_COLUMNS, importTemplate, parseOrgImport, type ImportRow } from './orgImport';

const REQUIRED = new Set(['level', 'code', 'parent']);

/** The rows with a problem, the line first. */
const Problems: React.FC<{ rows: ImportRow[] }> = ({ rows }) => {
  const { t } = useLanguage();
  return (
    <table className="w-full table-fixed text-left" aria-label={t('setup.org.import.problems')}>
      <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
        <tr>
          <th className="w-16 px-2 py-1.5">{t('importer.colLine')}</th>
          <th className="w-32 px-2 py-1.5">{t('setup.org.col.code')}</th>
          <th className="px-2 py-1.5">{t('setup.org.import.problems')}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {rows.map((r) => (
          <tr key={r.line}>
            <td className="px-2 py-1.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">{r.line}</td>
            <td className="truncate px-2 py-1.5 font-mono">{r.code || '—'}</td>
            <td className="px-2 py-1.5 text-rose-700 dark:text-rose-300">{r.problems.map((p) => t(`setup.org.import.problem.${p}`)).join(' · ')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

/**
 * Import the organisation from Excel or a pasted table, in the export's layout. The good rows
 * become unsaved changes on screen; Save sends them and the server checks the whole tree.
 */
export const OrgImportModal: React.FC<{ draft: Draft; onApply: (rows: ImportRow[]) => void; onClose: () => void }> = ({ draft, onApply, onClose }) => {
  const { t } = useLanguage();
  const [text, setText] = useState('');
  const parsed = useMemo(() => parseOrgImport(text, draft), [text, draft]);
  const bad = parsed.rows.filter((r) => r.problems.length);
  const good = parsed.rows.length - bad.length;
  const template = importTemplate(t);
  const columns: ImportColumnHelp[] = IMPORT_COLUMNS.map((c) => ({
    title: t(`setup.org.export.${c}`),
    required: REQUIRED.has(c),
    values: t(`setup.org.import.col.${c}`),
  }));
  const table = useMemo(() => (text.trim() ? parseDelimited(text.trim()) : []), [text]);
  const errorRows = useMemo(() => {
    const byLine = new Map<number, string[]>();
    for (const r of bad) byLine.set(r.line, r.problems.map((p) => t(`setup.org.import.problem.${p}`)));
    return errorRowsTable(table, byLine);
  }, [bad, table, t]);

  return (
    <ImportDialog
      title={t('setup.org.import.title')}
      intro={t('setup.org.import.intro')}
      template={{
        fileName: stampedFileName('organisation_template', 'xlsx'),
        rows: template,
        sheet: {
          lists: { 0: [...ORG_LEVELS], 6: ['Y', 'N'] },
          textCols: [1, 2, 3],
        },
      }}
      columns={columns}
      notes={<p>{t('setup.org.import.note')}</p>}
      placeholder={template[0].join('\t')}
      text={text}
      onText={setText}
      preview={
        !parsed.headerOk ? (
          <p role="alert" className="rounded-lg bg-rose-50 p-2 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{t('setup.org.import.badHeader')}</p>
        ) : bad.length ? (
          <Problems rows={bad} />
        ) : (
          <p className="text-slate-600 dark:text-slate-300">{t('setup.org.import.ready', { n: good })}</p>
        )
      }
      status={parsed.headerOk ? t('setup.org.import.status', { rows: parsed.rows.length, errors: bad.length }) : undefined}
      errorRows={errorRows}
      errorFileName={stampedFileName('organisation_import_errors', 'xlsx')}
      applyLabel={t('setup.org.import.apply', { n: good })}
      canApply={parsed.headerOk && good > 0}
      onApply={() => {
        onApply(parsed.rows);
        onClose();
      }}
      onClose={onClose}
    />
  );
};
