import React, { useState } from 'react';
import { CheckCircle2, Download, FileUp, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { toTsv } from '../../utils/csv';
import { readXlsx, type XlsxSheetOptions } from '../../utils/xlsx';
import { useDownloadTable } from '../../hooks/useDownloadTable';
import { buttonClass } from './Drawer';

export interface ImportColumnHelp {
  /** Column title as in the template. */
  title: string;
  required?: boolean;
  /** What the column takes. */
  values: string;
}

interface ImportDialogProps {
  title: string;
  /** One line under the title on the first step. */
  intro?: string;
  template: { fileName: string; rows: readonly (readonly string[])[]; sheet?: XlsxSheetOptions };
  columns: readonly ImportColumnHelp[];
  /** Extra notes under the column table (layouts, how existing data is merged). */
  notes?: React.ReactNode;
  placeholder: string;
  text: string;
  onText: (text: string) => void;
  /** The checked rows, shown on the second step. */
  preview: React.ReactNode;
  /** Left of the footer on the second step (counts, codes being checked). */
  status?: React.ReactNode;
  /** Header + rows with errors, for "Download rows with errors"; empty when none. */
  errorRows: readonly (readonly string[])[];
  errorFileName: string;
  applyLabel: string;
  canApply: boolean;
  onApply: () => void;
  onClose: () => void;
}

/** Prefix of the yellow instruction row generated on row 1 of every template. */
export const NOTICE_PREFIX = 'HOW TO FILL IN:';

/** Remove a leading notice or per-column hint row so every parser always sees the header on line 1. */
export function stripNoticeRow(text: string, headerRow?: readonly string[]): string {
  const lines = text.split(/\r?\n/);
  const norm = (s: string) => s.trim().toLowerCase();
  const expectedFirst = headerRow?.[0] ? norm(headerRow[0]) : '';
  const nonEmptyIdx = lines.reduce<number[]>((acc, l, i) => (l.trim() !== '' ? [...acc, i] : acc), []);
  if (!nonEmptyIdx.length) return text;
  const firstIdx = nonEmptyIdx[0];
  if (lines[firstIdx].trim().startsWith(NOTICE_PREFIX)) {
    return stripNoticeRow(lines.slice(firstIdx + 1).join('\n'), headerRow);
  }
  // Detect a per-column hint row right above the header by matching the second non-empty line's first cell.
  if (expectedFirst && nonEmptyIdx.length >= 2) {
    const firstCell = norm(lines[firstIdx].split(/[\t,;]/)[0] ?? '').replace(/^"|"$/g, '');
    const secondCell = norm(lines[nonEmptyIdx[1]].split(/[\t,;]/)[0] ?? '').replace(/^"|"$/g, '');
    if (firstCell !== expectedFirst && secondCell === expectedFirst) {
      return lines.slice(nonEmptyIdx[1]).join('\n');
    }
  }
  return text;
}

/** Build Excel notice/columnHints/required/hints options from ImportColumnHelp[] while preserving caller-supplied sheet options. */
export function mergeSheetOptionsFromColumns(columns: readonly ImportColumnHelp[], sheet?: XlsxSheetOptions): XlsxSheetOptions {
  const autoRequired = columns.flatMap((c, i) => (c.required ? [i] : []));
  const autoHints: Record<number, string> = {};
  columns.forEach((c, i) => {
    if (c.values.trim()) autoHints[i] = c.values.trim();
  });
  return {
    ...sheet,
    required: sheet?.required ?? autoRequired,
    hints: { ...autoHints, ...(sheet?.hints ?? {}) },
    columnHints: sheet?.columnHints ?? Object.keys(autoHints).length > 0,
  };
}

/**
 * The import steps every list shares: 1 template, file (chosen or dropped) or a table pasted from
 * Excel, with the column reference; 2 the checked rows, the rows with errors to download, apply.
 */
export const ImportDialog: React.FC<ImportDialogProps> = ({
  title, intro, template, columns, notes, placeholder, text, onText, preview, status, errorRows, errorFileName,
  applyLabel, canApply, onApply, onClose,
}) => {
  const { t } = useLanguage();
  const [step, setStep] = useState<1 | 2>(1);
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const download = useDownloadTable();

  // An Excel file becomes the same tab-separated text a copy from Excel gives, shown in the box.
  const readFile = (file: File) => {
    const excel = /\.xlsx$/i.test(file.name);
    const reader = new FileReader();
    reader.onerror = () => setReadError(String(reader.error));
    reader.onload = () => {
      const loaded = (raw: string) => {
        // Keep RuleImportModal's own notice/hint rows so its preview line numbers match Excel; strip auto-generated rows elsewhere.
        onText(template.sheet?.notice ? raw : stripNoticeRow(raw, template.rows[0]));
        setFileName(file.name);
        setReadError(null);
      };
      if (!excel) return loaded(String(reader.result ?? ''));
      readXlsx(reader.result as ArrayBuffer).then(
        (rows) => loaded(toTsv(rows)),
        (err: unknown) => setReadError(err instanceof Error ? err.message : String(err)),
      );
    };
    if (excel) reader.readAsArrayBuffer(file);
    else reader.readAsText(file);
  };
  const errorCount = Math.max(0, errorRows.length - 1);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-surface dark:bg-slate-900 rounded-2xl shadow-2xl text-xs animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h3>
            <p className="text-slate-500 dark:text-slate-400">
              {t('importer.stepOf', { step })} · {step === 1 ? t('importer.step1') : t('importer.step2')}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('common.close')} className={buttonClass.ghost}>
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {step === 1 ? (
            <>
              {intro && <p className="text-slate-600 dark:text-slate-300">{intro}</p>}
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => download(template.fileName, template.rows, title, mergeSheetOptionsFromColumns(columns, template.sheet))}
                  className={buttonClass.secondary}
                >
                  <Download className="w-3.5 h-3.5" /> {t('importer.downloadTemplate')}
                </button>
                <label className={`${buttonClass.secondary} cursor-pointer`}>
                  <FileUp className="w-3.5 h-3.5" /> {t('importer.chooseFile')}
                  <input
                    type="file"
                    accept=".xlsx,.csv,.txt,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/plain"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) readFile(file);
                      e.target.value = '';
                    }}
                  />
                </label>
                {fileName && <span className="text-slate-500 dark:text-slate-400">{t('importer.loaded', { name: fileName })}</span>}
                {readError && <span className="text-rose-600 dark:text-rose-400">{t('importer.readFailed', { error: readError })}</span>}
              </div>
              <textarea
                value={text}
                onChange={(e) => {
                  const raw = e.target.value;
                  onText(template.sheet?.notice ? raw : stripNoticeRow(raw, template.rows[0]));
                  setFileName(null);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) readFile(file);
                }}
                rows={10}
                placeholder={placeholder}
                aria-label={t('importer.pastedLabel')}
                className={`w-full p-2 font-mono rounded-lg border bg-white dark:bg-slate-800 outline-none ${
                  dragging ? 'border-blue-500 ring-2 ring-blue-200 dark:ring-blue-900' : 'border-slate-200 dark:border-slate-700'
                }`}
              />
              <p className="text-slate-500 dark:text-slate-400">{t('importer.pasteHint')}</p>
              <details className="text-slate-600 dark:text-slate-300">
                <summary className="cursor-pointer font-semibold">{t('importer.columns')}</summary>
                <table className="mt-2 w-full">
                  <thead className="text-[10px] uppercase text-slate-500 dark:text-slate-400 text-left">
                    <tr>
                      <th className="py-1 pr-3 w-36">{t('importer.colColumn')}</th>
                      <th className="py-1 pr-3 w-20">{t('importer.colRequired')}</th>
                      <th className="py-1">{t('importer.colValues')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {columns.map((c) => (
                      <tr key={c.title}>
                        <td className="py-1 pr-3 font-semibold font-mono">{c.title}</td>
                        <td className="py-1 pr-3">{c.required ? t('importer.required') : ''}</td>
                        <td className="py-1">{c.values}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {notes && <div className="mt-2 space-y-1 text-slate-500 dark:text-slate-400">{notes}</div>}
              </details>
            </>
          ) : (
            <>
              {errorCount > 0 && (
                <div className="flex items-center justify-end">
                  <button type="button" onClick={() => download(errorFileName, errorRows, title)} className={buttonClass.secondary}>
                    <Download className="w-3.5 h-3.5" /> {t('importer.downloadErrors', { n: errorCount })}
                  </button>
                </div>
              )}
              {preview}
            </>
          )}
        </div>

        <footer className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          {step === 2 ? (
            <div className="flex items-center gap-3 min-w-0">
              <button type="button" onClick={() => setStep(1)} className={buttonClass.secondary}>
                {t('importer.back')}
              </button>
              <span className="text-slate-500 dark:text-slate-400 truncate">{status}</span>
            </div>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className={buttonClass.secondary}>
              {t('common.cancel')}
            </button>
            {step === 1 ? (
              <button type="button" onClick={() => setStep(2)} disabled={!text.trim()} className={buttonClass.primary}>
                {t('importer.checkRows')}
              </button>
            ) : (
              <button type="button" onClick={onApply} disabled={!canApply} className={buttonClass.primary}>
                <CheckCircle2 className="w-3.5 h-3.5" /> {applyLabel}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
};
