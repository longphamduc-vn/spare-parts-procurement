import React, { useMemo, useState } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { stampedFileName } from '../../../utils/csv';
import { ImportDialog, type ImportColumnHelp } from '../../common/ImportDialog';
import { IMPORT_COLUMNS, parseProcessImport, type ImportRow } from './processDraft';

/** Import the process catalog from Excel or a pasted table; the good rows become unsaved changes. */
export const ProcessImportModal: React.FC<{ onApply: (rows: ImportRow[]) => void; onClose: () => void }> = ({ onApply, onClose }) => {
  const { t } = useLanguage();
  const [text, setText] = useState('');
  const rows = useMemo(() => parseProcessImport(text), [text]);
  const bad = (rows ?? []).filter((r) => r.problems.length);
  const good = (rows ?? []).length - bad.length;
  const header = IMPORT_COLUMNS.map((c) => t(`setup.processes.col.${c}`));
  const template = [header, ['BOND', t('setup.processes.import.example'), 'Y', '']];
  const columns: ImportColumnHelp[] = IMPORT_COLUMNS.map((c) => ({ title: t(`setup.processes.col.${c}`), required: c === 'name', values: t(`setup.processes.import.col.${c}`) }));
  const describe = (r: ImportRow) => r.problems.map((p) => t(`setup.processes.problem.${p}`)).join(' · ');

  return (
    <ImportDialog
      title={t('setup.processes.import.title')}
      intro={t('setup.processes.import.intro')}
      template={{ fileName: stampedFileName('processes_template', 'xlsx'), rows: template }}
      columns={columns}
      placeholder={header.join('\t')}
      text={text}
      onText={setText}
      preview={
        rows === null ? (
          text.trim() ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{t('setup.processes.import.badHeader')}</p> : null
        ) : bad.length ? (
          <ul className="space-y-1 text-rose-700 dark:text-rose-300">
            {bad.map((r) => (
              <li key={r.line}>{t('setup.processes.import.lineProblem', { line: r.line, problem: describe(r) })}</li>
            ))}
          </ul>
        ) : (
          <p className="text-slate-600 dark:text-slate-300">{t('setup.processes.import.ready', { n: good })}</p>
        )
      }
      errorRows={bad.length ? [[t('importer.colLine'), t('setup.processes.col.code'), t('setup.processes.import.problems')], ...bad.map((r) => [String(r.line), r.code, describe(r)])] : []}
      errorFileName="processes_import_errors.xlsx"
      applyLabel={t('setup.processes.import.apply', { n: good })}
      canApply={good > 0}
      onApply={() => {
        onApply(rows ?? []);
        onClose();
      }}
      onClose={onClose}
    />
  );
};
