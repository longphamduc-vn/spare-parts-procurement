import React, { useEffect, useMemo } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import type { OrgInUse, OrgRowReport } from '../../../types/masterData';
import { OrgTree } from './OrgTree';
import { orgTreeFromPreview } from './orgModel';
import { issueText } from './orgImportFormat';
import type { useOrgImport } from './useOrgImport';

type OrgImport = ReturnType<typeof useOrgImport>;

const Alert: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="alert" className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
    <div className="min-w-0 space-y-1">{children}</div>
  </div>
);

const InUseList: React.FC<{ entries: readonly OrgInUse[] }> = ({ entries }) => {
  const { t } = useLanguage();
  return (
    <Alert>
      <p className="font-semibold">{t('org.import.inUseTitle', { n: entries.length })}</p>
      <ul className="list-disc pl-4 space-y-0.5">
        {entries.map((e) => (
          <li key={`${e.kind}:${e.key}`}>{t('org.import.inUseEntry', { kind: t(`org.import.kind.${e.kind}`, e.kind), name: e.name || e.key, uses: e.used_by.join(', ') })}</li>
        ))}
      </ul>
    </Alert>
  );
};

/** Each row with a problem: errors (they block) in rose, warnings in amber. */
const RowIssues: React.FC<{ reports: readonly OrgRowReport[] }> = ({ reports }) => {
  const { t } = useLanguage();
  const shown = reports.filter((r) => r.errors.length || r.warnings.length);
  if (!shown.length) return null;
  return (
    <table className="w-full table-fixed text-left" aria-label={t('org.import.issues')}>
      <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500 dark:text-slate-400">
        <tr>
          <th className="py-1.5 px-2 w-16">{t('importer.colLine')}</th>
          <th className="py-1.5 px-2">{t('org.import.issues')}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {shown.map((r) => (
          <tr key={r.row}>
            <td className="py-1.5 px-2 font-mono tabular-nums text-slate-500 dark:text-slate-400 align-top">{r.row}</td>
            <td className="py-1.5 px-2 space-y-0.5">
              {r.errors.map((e, i) => (
                <div key={`e${i}`} title={e.message} className="text-rose-600 dark:text-rose-400">{issueText(t, e)}</div>
              ))}
              {r.warnings.map((w, i) => (
                <div key={`w${i}`} title={w.message} className="text-amber-700 dark:text-amber-400">{issueText(t, w)}</div>
              ))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

/** Step 2 of the import: runs the dry run when shown, then the problems and the tree that would be stored. */
export const OrgImportPreview: React.FC<{ imp: OrgImport }> = ({ imp }) => {
  const { t } = useLanguage();
  const { check, current, refusal, applyError, reports } = imp;
  useEffect(() => {
    void check();
  }, [check]);
  const result = current?.result;
  const nodes = useMemo(() => (result ? orgTreeFromPreview(result) : []), [result]);
  const inUse = refusal?.inUse.length ? refusal.inUse : (result?.in_use ?? []);

  if (!current || current.running) {
    return (
      <p role="status" className="py-10 text-center text-slate-500 dark:text-slate-400">
        <Loader2 className="w-4 h-4 inline animate-spin mr-1.5 text-blue-600" />
        {t('org.import.checking', { n: imp.paste.rows.length })}
      </p>
    );
  }
  return (
    <div className="space-y-3">
      {current.error && <Alert>{t('org.import.checkFailed', { error: current.error })}</Alert>}
      {applyError && <Alert>{t('org.import.applyFailed', { error: applyError })}</Alert>}
      {refusal && refusal.rows.length > 0 && <Alert>{t('org.import.refusedRows')}</Alert>}
      {inUse.length > 0 && <InUseList entries={inUse} />}
      <RowIssues reports={reports} />
      {result && (
        <>
          <p className="text-slate-600 dark:text-slate-300">{t('org.import.summary', result.counts)}</p>
          <OrgTree nodes={nodes} emptyText={t('org.import.emptyTree')} />
        </>
      )}
    </div>
  );
};
