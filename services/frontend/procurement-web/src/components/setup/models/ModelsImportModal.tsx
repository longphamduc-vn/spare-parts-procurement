import React, { useMemo, useState } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { parseDelimited, stampedFileName } from '../../../utils/csv';
import { errorRowsTable } from '../../../utils/importErrors';
import { ImportDialog, type ImportColumnHelp } from '../../common/ImportDialog';
import { IMPORT_COLUMNS, parseModelImport, type ImportRow } from './modelsFile';

/** Import production models from Excel or a pasted table; the good rows become unsaved changes. */
export const ModelsImportModal: React.FC<{ onApply: (rows: ImportRow[]) => void; onClose: () => void }> = ({ onApply, onClose }) => {
  const { t } = useLanguage();
  const { processes, lines } = useMasterData();
  const [text, setText] = useState('');
  const rows = useMemo(() => parseModelImport(text, processes), [text, processes]);
  const bad = (rows ?? []).filter((r) => r.problems.length);
  const good = (rows ?? []).length - bad.length;
  const header = IMPORT_COLUMNS.map((c) => t(`models.col.${c}`));
  // The example uses a line of this site, when there is one.
  const sample = lines.find((l) => l.processes.length);
  const template = [header, [sample?.id ?? '', sample?.processes[0] ?? '', t('models.import.example'), 'Y']];
  const columns: ImportColumnHelp[] = IMPORT_COLUMNS.map((c) => ({ title: t(`models.col.${c}`), required: c !== 'planned', values: t(`models.import.col.${c}`) }));
  const describe = (r: ImportRow) => r.problems.map((p) => t(`models.import.problem.${p}`)).join(' · ');

  const table = useMemo(() => (text.trim() ? parseDelimited(text.trim()) : []), [text]);
  const errorRows = useMemo(() => {
    const byLine = new Map<number, string[]>();
    for (const r of bad) byLine.set(r.line, r.problems.map((p) => t(`models.import.problem.${p}`)));
    return errorRowsTable(table, byLine);
  }, [bad, table, t]);

  return (
    <ImportDialog
      title={t('models.import.title')}
      intro={t('models.import.intro')}
      template={{
        fileName: stampedFileName('models_template', 'xlsx'),
        rows: template,
        sheet: { lists: { 3: ['Y', 'N'] } },
      }}
      columns={columns}
      placeholder={header.join('\t')}
      text={text}
      onText={setText}
      preview={
        rows === null ? (
          text.trim() ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{t('models.import.badHeader')}</p> : null
        ) : bad.length ? (
          <ul className="space-y-1 text-rose-700 dark:text-rose-300">
            {bad.map((r) => (
              <li key={r.line}>{t('setup.processes.import.lineProblem', { line: r.line, problem: describe(r) })}</li>
            ))}
          </ul>
        ) : (
          <p className="text-slate-600 dark:text-slate-300">{t('models.import.ready', { n: good })}</p>
        )
      }
      errorRows={errorRows}
      errorFileName={stampedFileName('models_import_errors', 'xlsx')}
      applyLabel={t('models.import.apply', { n: good })}
      canApply={good > 0}
      onApply={() => {
        onApply(rows ?? []);
        onClose();
      }}
      onClose={onClose}
    />
  );
};
