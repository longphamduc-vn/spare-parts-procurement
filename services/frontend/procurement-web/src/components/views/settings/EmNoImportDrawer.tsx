import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../common/Toast';
import { Drawer, buttonClass, inputClass } from '../../common/Drawer';
import { emNoToApi } from '../../../services/masterApi';
import { EM_NO_COLUMNS, emNoCsvRow, emNoRecord, previewEmNoImport } from '../../../utils/masterData';
import { downloadCsv, parseDelimited } from '../../../utils/csv';
import { FieldError } from './masterUi';
import { emNoCheckText, emNoErrorText } from './EmNoUi';

/** Paste or load EM Nos: new ones are added, existing ones updated, rows with errors skipped. */
export const EmNoImportDrawer: React.FC<{ canEditBudget: boolean; onClose: () => void }> = ({ canEditBudget, onClose }) => {
  const { t } = useLanguage();
  const { master, emIndex, saveBatch } = useMasterData();
  const notify = useToast();
  const [text, setText] = useState('');
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const preview = useMemo(
    () => (text.trim() ? previewEmNoImport(parseDelimited(text), master, emIndex, { canEditBudget }) : null),
    [text, master, emIndex, canEditBudget],
  );
  const ok = preview?.rows.filter((r) => !r.errors.length) ?? [];
  const bad = preview?.rows.filter((r) => r.errors.length) ?? [];

  const readFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => setText(String(reader.result ?? ''));
    reader.readAsText(file);
  };

  const template = () => {
    const example = emNoRecord({
      emNo: 'HWBMTL21EC0101', process: 'PA', modelProduct: 'Model A1', machine: 'CLEAN', unit: 'LOADING', assembly: 'BUFFER STAGE 1-1',
      element: '', maker: 'MAKER-01', shop: '', team: master.teams[0]?.id ?? '',
    });
    downloadCsv('em-no-template.csv', [[...EM_NO_COLUMNS], emNoCsvRow(example)]);
  };

  const importRows = async () => {
    const problems = await saveBatch('em-nos', ok.map((r) => emNoToApi(r.record)), []);
    if (problems.length) {
      setServerErrors(problems.map((p) => (p.key ? `${p.key}: ${emNoErrorText(t, p)}` : emNoErrorText(t, p))));
      return;
    }
    const added = ok.filter((r) => !r.existingId).length;
    notify(t('emNo.importDone', { added, updated: ok.length - added, skipped: bad.length }));
    onClose();
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={t('emNo.importTitle')}
      subtitle={t('emNo.importHint')}
      width="max-w-3xl"
      footer={
        <div className="flex items-center gap-2">
          <button type="button" className={buttonClass.secondary} onClick={template}>
            <Download className="w-3.5 h-3.5" /> {t('common.template')}
          </button>
          <div className="ml-auto flex gap-2">
            <button type="button" className={buttonClass.secondary} onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="button" className={buttonClass.primary} disabled={!ok.length} onClick={() => void importRows()}>
              {t('emNo.importRows', { count: ok.length })}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        <p className="text-slate-500 dark:text-slate-400">
          {t('emNo.importColumns', { columns: EM_NO_COLUMNS.join(', ') })}
        </p>
        <input type="file" accept=".csv,.tsv,.txt" aria-label={t('emNo.importFile')} onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} />
        <textarea aria-label={t('emNo.pasteLabel')} rows={6} value={text} onChange={(e) => setText(e.target.value)} className={`${inputClass} font-mono`} />
        <FieldError errors={serverErrors} />
        {preview?.missingColumns.length ? (
          <FieldError errors={[t('emNo.missingColumns', { columns: preview.missingColumns.join(', ') })]} />
        ) : preview ? (
          <>
            <div className="flex gap-3 font-semibold">
              <span className="text-emerald-700 dark:text-emerald-400">{t('emNo.countNew', { count: ok.filter((r) => !r.existingId).length })}</span>
              <span className="text-blue-700 dark:text-blue-400">{t('emNo.countUpdate', { count: ok.filter((r) => r.existingId).length })}</span>
              <span className="text-rose-600 dark:text-rose-400">{t('emNo.countErrors', { count: bad.length })}</span>
            </div>
            <table className="w-full">
              <thead className="text-[10px] uppercase text-slate-500 text-left dark:text-slate-400">
                <tr>
                  <th className="py-1">{t('emNo.col.row')}</th>
                  <th className="py-1">EM No</th>
                  <th className="py-1">{t('emNo.col.line')}</th>
                  <th className="py-1">{t('emNo.col.process')}</th>
                  <th className="py-1">{t('emNo.col.machine')}</th>
                  <th className="py-1">{t('emNo.col.result')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {preview.rows.slice(0, 200).map((r) => (
                  <tr key={r.row}>
                    <td className="py-1 font-mono text-slate-500 dark:text-slate-400">{r.row}</td>
                    <td className="py-1 font-mono">{r.record.emNo}</td>
                    <td className="py-1 font-mono">{r.record.line}</td>
                    <td className="py-1 font-mono">{r.record.process}</td>
                    <td className="py-1">{r.record.machine}</td>
                    <td className={`py-1 ${r.errors.length ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                      {r.errors.length ? r.errors.map((e) => emNoCheckText(t, e)).join('; ') : r.existingId ? t('emNo.resultUpdate') : t('emNo.resultNew')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : null}
      </div>
    </Drawer>
  );
};
