import React, { useMemo, useState } from 'react';
import { useProcurement } from '../../../context/ProcurementContext';
import { useReplenishment } from '../../../context/ReplenishmentContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useLanguage } from '../../../context/LanguageContext';
import type { Translate } from '../../../i18n/translate';
import { useToast } from '../../common/Toast';
import { ImportDialog, type ImportColumnHelp } from '../../common/ImportDialog';
import { lookupQCode } from '../../../data/nexacroItems';
import { useItemCheck } from '../../../hooks/useItemCheck';
import { parseDelimited, stampedFileName } from '../../../utils/csv';
import { errorRowsTable } from '../../../utils/importErrors';
import type { RequisitionPurpose } from '../../../types/requisition';
import {
  CART_IMPORT_COLUMNS,
  CART_IMPORT_FIELDS,
  REQUIRED_KEYS,
  cartTemplate,
  previewCartImport,
  type CartImportIssue,
  type CartImportRow,
} from '../../../utils/cartImport';

const issueText = (t: Translate, i: CartImportIssue) => t(i.key, i.vars);

/** The rows read from the file: ready to add, or refused with what to fix. */
const CartImportPreviewTable: React.FC<{ rows: readonly CartImportRow[]; missing: readonly string[]; checkError: string | null }> = ({ rows, missing, checkError }) => {
  const { t } = useLanguage();
  if (missing.length) return <p className="text-rose-600 dark:text-rose-400">{t('cartImport.error.missingColumns', { columns: missing.join(', ') })}</p>;
  return (
    <>
      {checkError && <p className="text-rose-600 dark:text-rose-400">{t('importer.checkFailed', { error: checkError })}</p>}
      <table className="w-full table-fixed">
        <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500 text-left dark:text-slate-400">
          <tr>
            <th className="py-1.5 px-2 w-14">{t('importer.colLine')}</th>
            <th className="py-1.5 px-2 w-36">Q-Code</th>
            <th className="py-1.5 px-2 w-24">{t('importer.colStatus')}</th>
            <th className="py-1.5 px-2">{t('cartImport.colIssues')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r) => (
            <tr key={r.line}>
              <td className="py-1.5 px-2 font-mono tabular-nums text-slate-500 dark:text-slate-400">{r.line}</td>
              <td className="py-1.5 px-2 font-mono">{r.code || '—'}</td>
              <td className={`py-1.5 px-2 font-bold ${r.entry ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                {t(r.entry ? 'importer.statusNEW' : 'importer.statusERROR')}
              </td>
              <td className="py-1.5 px-2 text-rose-600 dark:text-rose-400">{r.issues.map((i) => issueText(t, i)).join(' · ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
};

/** What each template column takes: the dialog's column table and the template's hints. */
export const cartImportColumns = (kind: RequisitionPurpose, t: Translate): ImportColumnHelp[] =>
  CART_IMPORT_COLUMNS[kind].map((k) => ({ title: CART_IMPORT_FIELDS[k].title, required: REQUIRED_KEYS.includes(k), values: t(`cartImport.col.${k}`) }));

/** Registration lines from an Excel file or a table pasted from Excel, into the open tab. */
export const CartImportModal: React.FC<{ kind: RequisitionPurpose; onClose: () => void }> = ({ kind, onClose }) => {
  const { demandReasons } = useProcurement();
  const { addToCart, setCart, cart } = useReplenishment();
  const { processes } = useMasterData();
  const notify = useToast();
  const { t } = useLanguage();
  const [text, setText] = useState('');

  const table = useMemo(() => (text.trim() ? parseDelimited(text) : []), [text]);
  // Read on every render (tens of rows): codes useItemCheck loads below are judged again at once.
  const preview = previewCartImport(table, { kind, lookup: lookupQCode, processes: processes.map((p) => p.code), demandTypes: demandReasons.map((r) => r.code) });
  const unknownCodes = preview.rows.filter((r) => r.code && !lookupQCode(r.code)).map((r) => r.code);
  const check = useItemCheck(unknownCodes);
  const ready = preview.rows.filter((r) => r.entry);
  const errorRows = errorRowsTable(table, new Map(preview.rows.filter((r) => !r.entry).map((r) => [r.line, r.issues.map((i) => issueText(t, i))])));

  const apply = () => {
    const snapshot = cart;
    const { added } = addToCart(ready.map((r) => r.entry!));
    notify(t('cartImport.done', { n: added.length }), { undo: () => setCart(snapshot) });
    onClose();
  };
  const fileBase = kind === 'QUOTE_ONLY' ? 'quote_requests' : 'purchase_lines';

  return (
    <ImportDialog
      title={t(kind === 'QUOTE_ONLY' ? 'cartImport.titleQuote' : 'cartImport.titlePurchase')}
      intro={t('cartImport.intro')}
      template={{ fileName: `${fileBase}_template.xlsx`, rows: cartTemplate(kind) }}
      columns={cartImportColumns(kind, t)}
      notes={<p>{t('cartImport.noteChecks')}</p>}
      placeholder={cartTemplate(kind).map((r) => r.join('\t')).join('\n')}
      text={text}
      onText={setText}
      preview={<CartImportPreviewTable rows={preview.rows} missing={preview.missing} checkError={check.error} />}
      status={check.checking ? t('importer.checkingCodes', { n: unknownCodes.length }) : t('cartImport.canImport', { n: ready.length, total: preview.rows.length })}
      errorRows={errorRows}
      errorFileName={stampedFileName(`${fileBase}_errors`, 'xlsx')}
      applyLabel={t('cartImport.apply', { n: ready.length })}
      canApply={ready.length > 0 && !check.checking}
      onApply={apply}
      onClose={onClose}
    />
  );
};
