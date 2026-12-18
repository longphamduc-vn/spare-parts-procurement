import { useCallback } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../components/common/Toast';
import { downloadXlsx, type XlsxCell, type XlsxSheetOptions } from '../utils/xlsx';

/** Save rows as a formatted Excel file; a failure is shown, not lost. */
export function useDownloadTable(): (fileName: string, rows: readonly (readonly XlsxCell[])[], sheetName?: string, options?: XlsxSheetOptions) => void {
  const { t } = useLanguage();
  const notify = useToast();
  return useCallback(
    (fileName, rows, sheetName, options) => {
      downloadXlsx(fileName, rows, sheetName, options).catch((err: unknown) =>
        notify(t('importer.downloadFailed', { error: err instanceof Error ? err.message : String(err) }), { tone: 'warning' }),
      );
    },
    [notify, t],
  );
}
