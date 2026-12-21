import React from 'react';
import { Download, FileDown, FileSpreadsheet, FileUp } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useDownloadTable } from '../../../hooks/useDownloadTable';
import type { PartCode, PartGroup } from '../../../types/ebom';
import { stampedFileName } from '../../../utils/csv';
import { MenuButton, type MenuItem } from '../../common/MenuButton';
import { useEbomRights } from '../useEbom';
import { CODE_IMPORT_TEMPLATE, exportCodeRows } from './codeImportRows';

export interface CodesSpreadsheetMenuProps {
  process: string;
  codes: readonly PartCode[];
  groups: readonly PartGroup[];
  onImport: () => void;
}

/**
 * Spreadsheet menu of the codes in use, as on the other screens: export (in the template's columns,
 * so it imports again), template and import. Import adds codes to the process and files them, so it
 * needs both rights; otherwise it says why.
 */
export const CodesSpreadsheetMenu: React.FC<CodesSpreadsheetMenuProps> = ({ process, codes, groups, onImport }) => {
  const { t } = useLanguage();
  const download = useDownloadTable();
  const rights = useEbomRights(process);
  const hints = Object.fromEntries(CODE_IMPORT_TEMPLATE[0].map((_, i) => [i, t(`ebomParts.import.col${i}`)]));
  const save = (name: string, rows: readonly (readonly string[])[]) =>
    download(stampedFileName(name, 'xlsx'), rows, t('ebomParts.codes.title'), { columnHints: true, required: [0], hints });
  const why = !process ? t('ebom.pickProcess') : !rights.rows ? rights.rowsWhy : !rights.parts ? t('ebomParts.readOnly') : '';
  const items: MenuItem[] = [
    { id: 'export', label: t('setup.menu.export'), icon: <Download className="w-3.5 h-3.5" />, disabled: !codes.length,
      onSelect: () => save(process ? `process_codes_${process}` : 'process_codes', exportCodeRows(process, codes, groups)) },
    { id: 'template', label: t('setup.menu.template'), icon: <FileDown className="w-3.5 h-3.5" />, onSelect: () => save('process_codes_template', CODE_IMPORT_TEMPLATE) },
    { id: 'import', label: t('setup.menu.import'), icon: <FileUp className="w-3.5 h-3.5" />, disabled: !!why, title: why || t('ebomParts.import.tip'), onSelect: onImport },
  ];
  return <MenuButton label={t('setup.menu.excel')} icon={<FileSpreadsheet className="w-3.5 h-3.5" />} items={items} />;
};
