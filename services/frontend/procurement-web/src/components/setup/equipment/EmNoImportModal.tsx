import React, { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { parseDelimited } from '../../../utils/csv';
import { previewEmNoImport, type EmNoImportRow } from '../../../utils/masterData';
import { ImportDialog } from '../../common/ImportDialog';
import { useToast } from '../../common/Toast';
import { emNoCheckText, emNoErrorText } from '../../views/settings/EmNoUi';
import { emNoColumnHelp, emNoErrorRows, emNoTemplate, emNoTemplateFile, saveEmNoImport } from './emNoImportFormat';

/** Paste → preview (web checks) → save the rows without errors; new EM Nos are added, others updated. */
function useEmNoImport(canEditBudget: boolean, canCreateLines: boolean, onDone: () => void) {
  const { t } = useLanguage();
  const { master, emIndex, saveBatch } = useMasterData();
  const notify = useToast();
  const [text, setText] = useState('');
  const [applying, setApplying] = useState(false);
  const [applyErrors, setApplyErrors] = useState<string[]>([]);
  const table = useMemo(() => (text.trim() ? parseDelimited(text) : []), [text]);
  const preview = useMemo(
    () => (table.length ? previewEmNoImport(table, master, emIndex, { canEditBudget, canCreateLines }) : null),
    [table, master, emIndex, canEditBudget, canCreateLines],
  );
  const ok = preview?.rows.filter((r) => !r.errors.length) ?? [];
  const bad = preview?.rows.filter((r) => r.errors.length) ?? [];

  const apply = async () => {
    setApplying(true);
    setApplyErrors([]);
    const problems = await saveEmNoImport(saveBatch, preview?.newLines ?? [], ok.map((r) => r.record));
    setApplying(false);
    if (problems.length) return setApplyErrors(problems.map((p) => (p.key ? `${p.key}: ${emNoErrorText(t, p)}` : emNoErrorText(t, p))));
    const added = ok.filter((r) => !r.existingId).length;
    notify(t('emNo.importDone', { added, updated: ok.length - added, skipped: bad.length }));
    onDone();
  };
  const onText = (next: string) => {
    setText(next);
    setApplyErrors([]);
  };
  return { text, onText, table, preview, ok, bad, applying, applyErrors, apply };
}

type EmNoImport = ReturnType<typeof useEmNoImport>;

const Alert: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="alert" className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
    <div className="min-w-0 space-y-1">{children}</div>
  </div>
);

const PREVIEW_ROWS = 200;

/** Step 2: what is missing, the save errors, then each row with its result. */
const EmNoImportPreview: React.FC<{ imp: EmNoImport }> = ({ imp }) => {
  const { t } = useLanguage();
  const { preview, applyErrors } = imp;
  if (!preview) return null;
  if (preview.missingColumns.length) return <Alert>{t('emNo.missingColumns', { columns: preview.missingColumns.join(', ') })}</Alert>;
  const result = (r: EmNoImportRow) => (r.errors.length ? r.errors.map((e) => emNoCheckText(t, e)).join('; ') : r.existingId ? t('emNo.resultUpdate') : t('emNo.resultNew'));
  return (
    <div className="space-y-3">
      {applyErrors.length > 0 && <Alert>{applyErrors.map((e) => <p key={e}>{t('setup.equipment.import.failed', { error: e })}</p>)}</Alert>}
      {preview.newLines.length > 0 && (
        <p className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200">
          {t('setup.equipment.import.newLines', { lines: preview.newLines.map((l) => l.id).join(', ') })}
        </p>
      )}
      <table className="w-full table-fixed text-left" aria-label={t('emNo.importTitle')}>
        <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500 dark:text-slate-400">
          <tr>
            <th className="py-1.5 px-2 w-14">{t('emNo.col.row')}</th>
            <th className="py-1.5 px-2 w-36">EM No</th>
            <th className="py-1.5 px-2 w-16">{t('emNo.col.line')}</th>
            <th className="py-1.5 px-2 w-16">{t('emNo.col.process')}</th>
            <th className="py-1.5 px-2 w-28">{t('emNo.col.machine')}</th>
            <th className="py-1.5 px-2">{t('emNo.col.result')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {preview.rows.slice(0, PREVIEW_ROWS).map((r) => (
            <tr key={r.row}>
              <td className="py-1.5 px-2 font-mono tabular-nums text-slate-500 dark:text-slate-400">{r.row}</td>
              <td className="py-1.5 px-2 font-mono tabular-nums truncate">{r.record.emNo}</td>
              <td className="py-1.5 px-2 font-mono">{r.record.line}</td>
              <td className="py-1.5 px-2 font-mono">{r.record.process}</td>
              <td className="py-1.5 px-2 truncate">{r.record.machine}</td>
              <td className={`py-1.5 px-2 ${r.errors.length ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>{result(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/** Import EM Nos on the shared dialog: template, xlsx / csv or paste, preview with row errors, save. */
/** `canCreateLines`: who may save lines; their import creates the lines that are not set up. */
export const EmNoImportModal: React.FC<{ canEditBudget: boolean; canCreateLines: boolean; onClose: () => void }> = ({ canEditBudget, canCreateLines, onClose }) => {
  const { t } = useLanguage();
  const { master } = useMasterData();
  const imp = useEmNoImport(canEditBudget, canCreateLines, onClose);
  const { ok, bad, preview } = imp;
  const errorRows = useMemo(
    () => (preview ? emNoErrorRows(imp.table, preview.rows, (r) => r.errors.map((e) => emNoCheckText(t, e))) : []),
    [imp.table, preview, t],
  );
  const added = ok.filter((r) => !r.existingId).length;
  const template = emNoTemplate(master);
  return (
    <ImportDialog
      title={t('emNo.importTitle')}
      intro={t('setup.equipment.import.intro')}
      template={{ fileName: emNoTemplateFile(), rows: template }}
      columns={emNoColumnHelp(t)}
      notes={<p>{t('setup.equipment.import.note')}</p>}
      placeholder={template.map((r) => r.join('\t')).join('\n')}
      text={imp.text}
      onText={imp.onText}
      preview={<EmNoImportPreview imp={imp} />}
      status={preview && !preview.missingColumns.length ? t('setup.equipment.import.status', { added, updated: ok.length - added, errors: bad.length }) : undefined}
      errorRows={errorRows}
      errorFileName="em_no_errors.xlsx"
      applyLabel={imp.applying ? t('setup.equipment.import.applying') : t('emNo.importRows', { count: ok.length })}
      canApply={ok.length > 0 && !imp.applying}
      onApply={() => void imp.apply()}
      onClose={onClose}
    />
  );
};
