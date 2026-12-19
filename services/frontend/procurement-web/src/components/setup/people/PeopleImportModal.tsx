import React, { useMemo, useState } from 'react';
import { OctagonX } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { useMasterData } from '../../../context/MasterDataContext';
import { useProcurement } from '../../../context/ProcurementContext';
import { ApiError } from '../../../services/procurementApi';
import { stampedFileName } from '../../../utils/csv';
import { PERSONNEL_ROLE_ORDER } from '../../../utils/permissions';
import { parsePersonnelRows } from '../../../utils/personnelImport';
import { ImportDialog, type ImportColumnHelp } from '../../common/ImportDialog';
import { useToast } from '../../common/Toast';
import { PEOPLE_IMPORT_COLUMNS, PEOPLE_IMPORT_KEYS, PEOPLE_TEMPLATE, peopleErrorRows, peopleImportPreview, peopleTemplateFile, type PeopleImportPreview } from './peopleImportFormat';

const describe = (err: unknown): string => (err instanceof ApiError ? `${err.detail} (${err.code})` : err instanceof Error ? err.message : String(err));

const PeoplePreview: React.FC<{ preview: PeopleImportPreview; applyError: string | null }> = ({ preview, applyError }) => {
  const { t } = useLanguage();
  return (
    <>
      {applyError && (
        <div role="alert" className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
          {t('setup.people.import.failed', { error: applyError })}
        </div>
      )}
      <div className="flex items-center gap-4">
        <span className="text-emerald-700 font-bold dark:text-emerald-400">{t('importer.countNew', { n: preview.members.length })}</span>
        <span className="text-rose-600 font-bold dark:text-rose-400">{t('importer.countError', { n: preview.errorCount })}</span>
      </div>
      <table className="w-full table-fixed">
        <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500 text-left dark:text-slate-400">
          <tr>
            <th className="py-1.5 px-2 w-12">{t('importer.colLine')}</th>
            <th className="py-1.5 px-2 w-28">{t('setup.people.col.employeeNo')}</th>
            <th className="py-1.5 px-2 w-44">{t('setup.people.col.name')}</th>
            <th className="py-1.5 px-2 w-44">{t('setup.people.col.team')}</th>
            <th className="py-1.5 px-2">{t('importer.colStatus')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {preview.rows.map((r) => (
            <tr key={r.line}>
              <td className="py-1.5 px-2 font-mono tabular-nums text-slate-500 dark:text-slate-400">{r.line}</td>
              <td className="py-1.5 px-2 font-mono font-bold truncate" title={r.employeeNo}>{r.employeeNo || '—'}</td>
              <td className="py-1.5 px-2 truncate" title={r.name}>{r.name || '—'}</td>
              <td className="py-1.5 px-2 truncate" title={r.team}>{r.team || '—'}</td>
              <td className="py-1.5 px-2">
                {r.errors.length ? (
                  r.errors.map((m) => (
                    <div key={m} className="text-rose-600 dark:text-rose-400 flex items-center gap-1">
                      <OctagonX className="w-3 h-3 shrink-0" /> {m}
                    </div>
                  ))
                ) : (
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">{t('importer.statusNEW')}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
};

/** The pasted text, its rows checked by parsePersonnelRows, and saving the valid ones. */
function usePeopleImport(onClose: () => void) {
  const { t } = useLanguage();
  const notify = useToast();
  const { teamsList, personnelList, importPersonnelFromExcel } = useProcurement();
  const { activeProcessCodes } = useMasterData();
  const [text, setText] = useState('');
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);

  const preview = useMemo(() => {
    const parsed = parsePersonnelRows(text, {
      teams: teamsList,
      processes: activeProcessCodes,
      existing: new Set(personnelList.map((p) => p.employeeId.toUpperCase())),
    });
    return peopleImportPreview(text, parsed);
  }, [text, teamsList, activeProcessCodes, personnelList]);

  const apply = async () => {
    setApplying(true);
    setApplyError(null);
    try {
      await importPersonnelFromExcel(preview.members);
    } catch (err) {
      setApplyError(describe(err));
      return;
    } finally {
      setApplying(false);
    }
    notify(t('setup.people.excelDone', { n: preview.members.length, skipped: preview.errorCount }), preview.errorCount ? { tone: 'warning' } : undefined);
    onClose();
  };
  return { text, setText, preview, applying, applyError, apply };
}

/**
 * Import people from an Excel/CSV file or a pasted table (Settings › People): rows are read by
 * parsePersonnelRows (the same checks as the old People screen) and saved through the personnel store.
 */
export const PeopleImportModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useLanguage();
  const { text, setText, preview, applying, applyError, apply } = usePeopleImport(onClose);
  const errorRows = useMemo(() => peopleErrorRows(preview), [preview]);

  const columns: ImportColumnHelp[] = PEOPLE_IMPORT_COLUMNS.map((title, i) => ({
    title,
    required: i < 3,
    values: t(`setup.people.import.col.${PEOPLE_IMPORT_KEYS[i]}`, { roles: PERSONNEL_ROLE_ORDER.join(', ') }),
  }));

  return (
    <ImportDialog
      title={t('setup.people.import.title')}
      intro={t('setup.people.import.intro')}
      template={peopleTemplateFile()}
      columns={columns}
      notes={<p>{t('setup.people.import.note')}</p>}
      placeholder={PEOPLE_TEMPLATE.map((r) => r.join('\t')).join('\n')}
      text={text}
      onText={setText}
      preview={<PeoplePreview preview={preview} applyError={applyError} />}
      errorRows={errorRows}
      errorFileName={stampedFileName('people_errors', 'xlsx')}
      applyLabel={applying ? t('setup.people.import.applying') : t('setup.people.import.apply', { n: preview.members.length })}
      canApply={preview.members.length > 0 && !applying}
      onApply={() => void apply()}
      onClose={onClose}
    />
  );
};
