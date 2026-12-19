import React, { useMemo, useState } from 'react';
import { useProcurement } from '../../context/ProcurementContext';
import { newId, useReplenishment } from '../../context/ReplenishmentContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../common/Toast';
import { ImportDialog, ImportColumnHelp } from '../common/ImportDialog';
import { lookupQCode } from '../../data/nexacroItems';
import { useItemCheck } from '../../hooks/useItemCheck';
import { parseDelimited, stampedFileName } from '../../utils/csv';
import { errorRowsTable } from '../../utils/importErrors';
import type { SubstituteGroup } from '../../types/replenishment';
import { SUBSTITUTE_TEMPLATE, previewSubstituteImport } from '../../utils/substitutes';

const STATUS_STYLE = {
  NEW: 'text-emerald-700 dark:text-emerald-400',
  UPDATE: 'text-blue-600 dark:text-blue-400',
  ERROR: 'text-rose-600 dark:text-rose-400',
} as const;

/**
 * Import a list of interchangeable Q-Codes (LEC and engineers). Each group becomes a
 * substitute group, or extends the existing group it shares a name or a code with.
 * Purchase Registration then suggests these codes as code changes.
 */
export const SubstituteImportModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { currentUser } = useProcurement();
  const { groups, rules, saveGroups, replaceRulesAndGroups, itemsVersion } = useReplenishment();
  const notify = useToast();
  const { t } = useLanguage();
  const [text, setText] = useState('');

  const table = useMemo(() => (text.trim() ? parseDelimited(text) : []), [text]);
  const preview = useMemo(
    () => (table.length ? previewSubstituteImport(table, { lookup: lookupQCode, groups }) : []),
    // itemsVersion: the codes read by useItemCheck below are judged again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [table, groups, itemsVersion],
  );
  const unknownCodes = preview.flatMap((g) => g.codes).filter((c) => !lookupQCode(c));
  const check = useItemCheck(unknownCodes);
  const valid = preview.filter((g) => g.status !== 'ERROR');

  const errorRows = useMemo(() => {
    const byLine = new Map<number, string[]>();
    preview.filter((g) => g.errors.length).forEach((g) => g.lines.forEach((l) => byLine.set(l, g.errors)));
    // The long layout has a header row (a group column); the wide one is codes only, unless titled "Q-Code 1, …".
    const hasHeader = preview.length > 0 && preview[0].line > 1;
    return errorRowsTable(table, byLine, hasHeader);
  }, [table, preview]);

  const columns: ImportColumnHelp[] = SUBSTITUTE_TEMPLATE[0].map((title, i) => ({
    title,
    required: i < 2,
    values: t(`substituteImport.col${i}`),
  }));

  const apply = () => {
    const previous = groups;
    const now = new Date().toISOString();
    const incoming: SubstituteGroup[] = valid.map((g) => {
      const base = g.targetId ? groups.find((x) => x.id === g.targetId) : undefined;
      return {
        id: base?.id ?? newId('grp'),
        name: g.name,
        direction: g.direction,
        primaryCode: g.primaryCode,
        codes: g.codes,
        note: g.note,
        createdBy: base?.createdBy ?? currentUser.employeeId,
        updatedAt: now,
      };
    });
    saveGroups(incoming);
    const added = valid.filter((g) => g.status === 'NEW').length;
    notify(t('substituteImport.done', { added, extended: valid.length - added }), {
      undo: () => replaceRulesAndGroups(rules, previous),
    });
    onClose();
  };

  const previewBody = (
    <>
      {check.error && <p className="text-rose-600 dark:text-rose-400">{t('importer.checkFailed', { error: check.error })}</p>}
      <table className="w-full">
        <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500 text-left dark:text-slate-400">
          <tr>
            <th className="py-1.5 px-2 w-12">{t('importer.colLine')}</th>
            <th className="py-1.5 px-2 w-36">{t('substituteImport.colGroup')}</th>
            <th className="py-1.5 px-2 w-24">{t('importer.colStatus')}</th>
            <th className="py-1.5 px-2">{t('substituteImport.colCodes')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {preview.map((g) => (
            <tr key={g.line}>
              <td className="py-1.5 px-2 font-mono tabular-nums text-slate-500 dark:text-slate-400">{g.line}</td>
              <td className="py-1.5 px-2 font-semibold truncate max-w-[140px]" title={g.name}>
                {g.name}
              </td>
              <td className={`py-1.5 px-2 font-bold ${STATUS_STYLE[g.status]}`}>{t(`importer.status${g.status}`)}</td>
              <td className="py-1.5 px-2 space-y-0.5">
                <div className="font-mono">{g.codes.map((c) => (c === g.primaryCode ? `${c}★` : c)).join(g.direction === 'ONE_WAY' ? ' → ' : ' ⇄ ')}</div>
                {g.errors.map((e) => (
                  <div key={e} className="text-rose-600 dark:text-rose-400">
                    {e}
                  </div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );

  return (
    <ImportDialog
      title={t('substituteImport.title')}
      intro={t('substituteImport.intro')}
      template={{ fileName: 'substitute_groups_template.xlsx', rows: SUBSTITUTE_TEMPLATE }}
      columns={columns}
      notes={
        <>
          <p>{t('substituteImport.noteWide')}</p>
          <p>{t('substituteImport.noteMerge')}</p>
        </>
      }
      placeholder={'QCAB07457\tQDAB76216\nQCAC06726\tQCAC06729\tQCAC06722'}
      text={text}
      onText={setText}
      preview={previewBody}
      status={
        check.checking
          ? t('importer.checkingCodes', { n: unknownCodes.length })
          : t('substituteImport.canImport', { n: valid.length, total: preview.length })
      }
      errorRows={errorRows}
      errorFileName={stampedFileName('substitute_groups_errors', 'xlsx')}
      applyLabel={t('substituteImport.apply', { n: valid.length })}
      canApply={valid.length > 0 && !check.checking}
      onApply={apply}
      onClose={onClose}
    />
  );
};
