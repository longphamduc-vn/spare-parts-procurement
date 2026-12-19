import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../common/Toast';
import { useDownloadTable } from '../../hooks/useDownloadTable';
import { emsPoApi, type EmsPoLine } from '../../services/emsPoApi';
import { EXPORT_HEADER, exportFileName, exportRows } from './poExcel';
import { CORRECTABLE_FIELDS } from '../../services/emsPoApi';
import { queryOf, type PoFilters } from './poLines';
import { SIGNED_OUT, poErrorText } from './poErrors';

/** The server's largest page (ems_po_read.MAX_LIMIT). */
const EXPORT_PAGE = 500;
/** A bigger export is cut: narrow the filters (a month, a view) instead. */
export const MAX_EXPORT = 20000;

/** Reads every line of the filters, page by page, up to MAX_EXPORT. */
async function readAll(token: string, filters: PoFilters): Promise<{ lines: EmsPoLine[]; total: number }> {
  const lines: EmsPoLine[] = [];
  let total = 0;
  do {
    const page = await emsPoApi.lines(token, { ...queryOf(filters, lines.length), limit: EXPORT_PAGE });
    total = page.total;
    lines.push(...page.lines);
    if (!page.lines.length) break;
  } while (lines.length < Math.min(total, MAX_EXPORT));
  return { lines: lines.slice(0, MAX_EXPORT), total };
}

/** Export of the lines the filters show (all pages) as the Excel file the import reads back. */
export function usePoExport(filters: PoFilters) {
  const { t } = useLanguage();
  const { getToken } = useAuth();
  const notify = useToast();
  const download = useDownloadTable();
  const [exporting, setExporting] = useState(false);

  const run = async () => {
    const token = getToken();
    if (!token) return notify(poErrorText(t, SIGNED_OUT), { tone: 'warning' });
    setExporting(true);
    try {
      const { lines, total } = await readAll(token, filters);
      const firstFact = 1 + CORRECTABLE_FIELDS.length;
      const readOnly = Array.from({ length: EXPORT_HEADER.length - firstFact }, (_, i) => firstFact + i);
      const hints: Record<number, string> = { 0: 'Required. WO No of a stored line.' };
      CORRECTABLE_FIELDS.forEach((f, i) => {
        hints[1 + i] = `Editable (${f}). Leave blank to revert to EMS value.`;
      });
      readOnly.forEach((col) => {
        hints[col] = 'Read-only (from EMS)';
      });
      download(exportFileName(), exportRows(lines), 'PO lines', { required: [0], readOnly, textCols: [0, 3], hints, columnHints: true });
      if (total > lines.length) {
        notify(t('poTracking.export.cut', 'Only the first {{n}} of {{total}} lines were exported: narrow the filters.', { n: lines.length, total }), { tone: 'warning' });
      }
    } catch (err) {
      notify(poErrorText(t, err), { tone: 'warning' });
    } finally {
      setExporting(false);
    }
  };

  return { exporting, run };
}
