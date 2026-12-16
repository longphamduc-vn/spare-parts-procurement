import React, { useMemo, useState } from 'react';
import { OctagonX } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useProcurement } from '../../../context/ProcurementContext';
import type { SourcingContacts } from '../../../utils/sourcing';
import { ImportDialog, type ImportColumnHelp } from '../../common/ImportDialog';
import { useToast } from '../../common/Toast';
import {
  CONTACT_IMPORT_COLUMNS, CONTACT_IMPORT_KEYS, CONTACT_TEMPLATE, contactErrorRows, contactImportPreview, contactTemplateFile, importSaves,
  type ContactImportPreview,
} from './contactsImportFormat';
import type { ContactSave } from './useSourcingContacts';
import { ROLE_LABEL } from './useContacts';

const TH = 'py-1.5 px-2';
const TD = 'py-1.5 px-2 truncate';

const RowStatus: React.FC<{ errors: string[]; update: boolean }> = ({ errors, update }) => {
  const { t } = useLanguage();
  if (!errors.length) return <span className="font-bold text-emerald-700 dark:text-emerald-400">{t(update ? 'importer.statusUPDATE' : 'importer.statusNEW')}</span>;
  return (
    <>
      {errors.map((m) => (
        <div key={m} className="text-rose-600 dark:text-rose-400 flex items-center gap-1">
          <OctagonX className="w-3 h-3 shrink-0" /> {m}
        </div>
      ))}
    </>
  );
};

const Preview: React.FC<{ preview: ContactImportPreview }> = ({ preview }) => {
  const { t } = useLanguage();
  const valid = preview.rows.filter((r) => !r.errors.length);
  return (
    <>
      <div className="flex items-center gap-4 font-bold">
        <span className="text-emerald-700 dark:text-emerald-400">{t('importer.countNew', { n: valid.filter((r) => !r.update).length })}</span>
        <span className="text-blue-700 dark:text-blue-300">{t('importer.countUpdate', { n: valid.filter((r) => r.update).length })}</span>
        <span className="text-rose-600 dark:text-rose-400">{t('importer.countError', { n: preview.rows.length - valid.length })}</span>
      </div>
      <table className="w-full table-fixed">
        <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500 text-left dark:text-slate-400">
          <tr>
            <th className={`${TH} w-12`}>{t('importer.colLine')}</th>
            <th className={`${TH} w-28`}>{t('sourcing.setup.col.role')}</th>
            <th className={`${TH} w-28`}>{t('sourcing.setup.col.employeeId')}</th>
            <th className={`${TH} w-44`}>{t('sourcing.setup.col.name')}</th>
            <th className={TH}>{t('importer.colStatus')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {preview.rows.map((r) => (
            <tr key={r.line}>
              <td className={`${TD} font-mono tabular-nums text-slate-500 dark:text-slate-400`}>{r.line}</td>
              <td className={TD}>{r.role ? ROLE_LABEL[r.role] : '—'}</td>
              <td className={`${TD} font-mono font-bold`}>{r.employeeNo || '—'}</td>
              <td className={TD} title={r.name}>{r.name || '—'}</td>
              <td className={TD}>
                <RowStatus errors={r.errors} update={r.update} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
};

/** Settings › Contacts › Import: a file or a table pasted from Excel, checked row by row, then saved. */
export const ContactsImportModal: React.FC<{ existing: SourcingContacts; onSave: (items: ContactSave[]) => Promise<string | null>; onClose: () => void }> = ({ existing, onSave, onClose }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const { personnelList } = useProcurement();
  const [text, setText] = useState('');
  const [applying, setApplying] = useState(false);
  const preview = useMemo(
    () =>
      contactImportPreview(text, existing, personnelList, {
        role: t('sourcing.setup.import.badRole'),
        employeeNo: t('sourcing.setup.import.noEmployee'),
        notInPeople: (no) => t('sourcing.setup.import.notInPeople', { no }),
        badEmail: t('sourcing.badEmail'),
        repeated: (no) => t('sourcing.setup.import.repeated', { no }),
      }),
    [text, existing, personnelList, t],
  );
  const saves = useMemo(() => importSaves(preview.rows), [preview]);
  const errorRows = useMemo(() => contactErrorRows(preview), [preview]);

  const apply = async () => {
    setApplying(true);
    const failed = await onSave(saves);
    setApplying(false);
    if (failed) return notify(t('sourcing.setup.import.failed', { error: failed }), { tone: 'warning' });
    notify(t('sourcing.setup.import.done', { n: saves.length }));
    onClose();
  };
  const columns: ImportColumnHelp[] = CONTACT_IMPORT_COLUMNS.map((title, i) => ({ title, required: i < 2, values: t(`sourcing.setup.import.col.${CONTACT_IMPORT_KEYS[i]}`) }));

  return (
    <ImportDialog
      title={t('sourcing.setup.import.title')}
      intro={t('sourcing.setup.import.intro')}
      template={contactTemplateFile()}
      columns={columns}
      notes={<p>{t('sourcing.setup.import.note')}</p>}
      placeholder={CONTACT_TEMPLATE.map((r) => r.join('\t')).join('\n')}
      text={text}
      onText={setText}
      preview={<Preview preview={preview} />}
      errorRows={errorRows}
      errorFileName="contacts_errors.xlsx"
      applyLabel={applying ? t('sourcing.setup.import.applying') : t('sourcing.setup.import.apply', { n: saves.length })}
      canApply={saves.length > 0 && !applying}
      onApply={() => void apply()}
      onClose={onClose}
    />
  );
};
