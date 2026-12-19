import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import type { Translate } from '../../i18n/translate';
import { stampedFileName } from '../../utils/csv';
import { CORRECTABLE_FIELDS } from '../../services/emsPoApi';
import { ImportDialog, type ImportColumnHelp } from '../common/ImportDialog';
import { CORRECTION_COLUMN, TEMPLATE_ROWS, WO_COLUMN, templateFileName, type RowProblem } from './poExcel';
import { FIELD_LABEL } from './poLines';
import { MAX_CORRECTIONS, usePoImport, type PoImport } from './usePoImport';

const PROBLEM_TEXT: Record<RowProblem, string> = {
  noWo: 'No WO No.',
  duplicateWo: 'This WO No is already on an earlier row.',
  tooLong: 'A value is longer than 200 characters.',
};

interface Problem {
  line: number;
  woNo: string;
  text: string;
}

/** The rows that stop the import: checked here first, then those the server refused. */
function problemsOf(imp: PoImport, t: Translate): Problem[] {
  const local = imp.parsed.rows
    .filter((r) => r.problem)
    .map((r) => ({ line: r.line, woNo: r.woNo, text: t(`poTracking.import.problem.${r.problem}`, PROBLEM_TEXT[r.problem as RowProblem]) }));
  const refused = imp.refused.map((r) => ({
    line: r.line,
    woNo: r.woNo,
    text: t('poTracking.import.noLine', 'No stored line with this WO No: load its month first.'),
  }));
  return [...local, ...refused];
}

/** Bulk corrections from Excel (the exported file or the template), all or none (docs/plans/ems-po-tracking-plan.md). */
export const PoImportModal: React.FC<{ onDone: () => void; onClose: () => void }> = ({ onDone, onClose }) => {
  const { t } = useLanguage();
  const imp = usePoImport(onDone);
  const problems = problemsOf(imp, t);
  const columns: ImportColumnHelp[] = [
    { title: WO_COLUMN, required: true, values: t('poTracking.import.colWo', 'The WO No of a stored line.') },
    ...CORRECTABLE_FIELDS.map((f) => ({
      title: CORRECTION_COLUMN[f],
      values: t('poTracking.import.colField', '{{field}}: the right value; empty gives the EMS value back.', {
        field: t(`poTracking.field.${f}`, FIELD_LABEL[f]),
      }),
    })),
  ];
  const errorRows = problems.length ? [[t('importer.colLine'), WO_COLUMN, t('poTracking.import.problems', 'Rows with a problem')], ...problems.map((p) => [String(p.line), p.woNo, p.text])] : [];

  return (
    <ImportDialog
      title={t('poTracking.import.title', 'Import corrections')}
      intro={t('poTracking.import.intro', 'Edit the correction columns of an exported file (or the template) and import it. EMS is not changed.')}
      template={{ fileName: templateFileName(), rows: TEMPLATE_ROWS, sheet: { textCols: [0, 3] } }}
      columns={columns}
      notes={
        <>
          <p>{t('poTracking.import.noteColumns', 'Only WO No and the correction columns are read; a correction column left out of the file is not touched.')}</p>
          <p>{t('poTracking.import.noteAllOrNone', 'All or none: one refused row and nothing is saved.')}</p>
        </>
      }
      placeholder={[...TEMPLATE_ROWS[0]].join('\t')}
      text={imp.text}
      onText={imp.setText}
      preview={<ImportPreview imp={imp} problems={problems} />}
      status={imp.parsed.headerOk
        ? t('poTracking.import.status', '{{rows}} row(s), {{n}} correction(s), {{errors}} with a problem', {
          rows: imp.parsed.rows.length, n: imp.corrections, errors: problems.length,
        })
        : undefined}
      errorRows={errorRows}
      errorFileName={stampedFileName('po_corrections_errors', 'xlsx')}
      applyLabel={imp.applying ? t('poTracking.import.applying', 'Importing…') : t('poTracking.import.apply', 'Import {{n}} correction(s)', { n: imp.corrections })}
      canApply={imp.canApply}
      onApply={() => void imp.apply()}
      onClose={onClose}
    />
  );
};

const ImportPreview: React.FC<{ imp: PoImport; problems: Problem[] }> = ({ imp, problems }) => {
  const { t } = useLanguage();
  const notes = [
    !imp.parsed.headerOk && t('poTracking.import.badHeader', 'The first row needs a "WO No" column and at least one correction column.'),
    imp.tooMany && t('poTracking.import.tooMany', 'At most {{max}} corrections at once: split the file.', { max: MAX_CORRECTIONS }),
    imp.error,
  ].filter(Boolean) as string[];
  return (
    <div className="space-y-3">
      {notes.map((n) => (
        <p key={n} role="alert" className="rounded-lg bg-rose-50 p-2 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{n}</p>
      ))}
      {problems.length > 0 ? (
        <table className="w-full table-fixed text-left" aria-label={t('poTracking.import.problems', 'Rows with a problem')}>
          <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
            <tr>
              <th className="w-16 px-2 py-1.5">{t('importer.colLine')}</th>
              <th className="w-40 px-2 py-1.5">{WO_COLUMN}</th>
              <th className="px-2 py-1.5">{t('poTracking.import.problems', 'Rows with a problem')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {problems.map((p) => (
              <tr key={`${p.line}-${p.woNo}`}>
                <td className="px-2 py-1.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">{p.line}</td>
                <td className="truncate px-2 py-1.5 font-mono">{p.woNo || '—'}</td>
                <td className="px-2 py-1.5 text-rose-700 dark:text-rose-300">{p.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : imp.parsed.headerOk && (
        <p className="text-slate-600 dark:text-slate-300">
          {t('poTracking.import.ready', '{{n}} correction(s) on {{rows}} row(s) are ready.', { n: imp.corrections, rows: imp.parsed.rows.length })}
        </p>
      )}
    </div>
  );
};
