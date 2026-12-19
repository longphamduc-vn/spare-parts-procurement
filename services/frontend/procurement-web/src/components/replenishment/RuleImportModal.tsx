import React, { useMemo, useState } from 'react';
import { AlertTriangle, OctagonX } from 'lucide-react';
import { useProcurement } from '../../context/ProcurementContext';
import { newId, useReplenishment } from '../../context/ReplenishmentContext';
import { useMasterData } from '../../context/MasterDataContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../common/Toast';
import { ImportDialog, ImportColumnHelp } from '../common/ImportDialog';
import { lookupQCode } from '../../data/nexacroItems';
import { useItemCheck } from '../../hooks/useItemCheck';
import { parseDelimited, stampedFileName } from '../../utils/csv';
import { errorRowsTable } from '../../utils/importErrors';
import { ImportMode, ImportPreview, RULE_TEMPLATE_LAYOUT, applyRuleImport, dropNoticeRows, noticeRowCount, previewRuleImport, ruleSheetOptions, ruleTemplateTable, templateExample } from '../../utils/ruleImport';

const MODES: ImportMode[] = ['MERGE', 'ADD_ONLY', 'REPLACE'];

const STATUS_STYLE = {
  NEW: 'text-emerald-700 dark:text-emerald-400',
  UPDATE: 'text-blue-600 dark:text-blue-400',
  ERROR: 'text-rose-600 dark:text-rose-400',
} as const;

/** Import replenishment rules from a CSV file or a table pasted from Excel. */
export const RuleImportModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { currentUser, personnelList, teamsList, currentTeam } = useProcurement();
  const { rules, groups, replaceRulesAndGroups, setLeadTimes, leadTimes, customNames, setCustomName, itemsVersion } = useReplenishment();
  const { processes } = useMasterData();
  const notify = useToast();
  const { t } = useLanguage();

  const [text, setText] = useState('');
  const [mode, setMode] = useState<ImportMode>('MERGE');
  const [showOnlyIssues, setShowOnlyIssues] = useState(false);

  const sheet = useMemo(() => (text.trim() ? parseDelimited(text) : []), [text]);
  // The preview numbers lines as in the sheet (instruction row included); the error file has no instruction row.
  const table = useMemo(() => dropNoticeRows(sheet), [sheet]);
  const skipped = noticeRowCount(sheet);
  const preview: ImportPreview | null = useMemo(() => {
    if (!table.length) return null;
    return previewRuleImport(sheet, {
      lookup: lookupQCode,
      existingRules: rules,
      teams: teamsList,
      makeId: () => newId('rule'),
      existingGroups: groups,
      resolveOwner: (id) => personnelList.find((p) => p.employeeId === id)?.name ?? null,
      customNameFor: (code) => customNames[code],
      currentUser,
      now: new Date(),
      processes: processes.map((p) => p.code),
      teamProcesses: (teamId) => teamsList.find((x) => x.id === teamId)?.assignedProcesses ?? [],
    });
    // itemsVersion: the codes read by useItemCheck below are judged again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, table, rules, groups, personnelList, currentUser, customNames, teamsList, currentTeam, processes, itemsVersion]);
  const unknownCodes = preview?.rows.filter((r) => r.code && !lookupQCode(r.code)).map((r) => r.code) ?? [];
  const check = useItemCheck(unknownCodes);

  const errorRows = useMemo(
    () => errorRowsTable(table, new Map((preview?.rows ?? []).filter((r) => r.errors.length).map((r) => [r.line - skipped, r.errors]))),
    [table, preview, skipped],
  );

  const example = templateExample(teamsList, processes, currentTeam);
  const columns: ImportColumnHelp[] = RULE_TEMPLATE_LAYOUT.map((c) => ({
    title: c.title,
    required: c.required,
    values: t(`ruleImport.col.${c.key}`),
  }));

  const apply = () => {
    if (!preview) return;
    const result = applyRuleImport(preview, mode, rules, groups, currentUser, new Date(), () => newId('grp'), (c) => customNames[c]);
    const previous = { rules, groups, leadTimes };
    const previousNames = { ...customNames };
    replaceRulesAndGroups(result.rules, result.groups);
    setLeadTimes(result.leadTimes);
    Object.entries(result.customNames).forEach(([code, name]) => setCustomName(code, name));
    notify(t('ruleImport.done', { applied: result.applied, skipped: result.skipped, errors: preview.counts.ERROR }), {
      undo: () => {
        replaceRulesAndGroups(previous.rules, previous.groups);
        // Restore lead times the import changed.
        setLeadTimes(Object.fromEntries(Object.keys(result.leadTimes).map((c) => [c, previous.leadTimes[c]])));
        Object.keys(result.customNames).forEach((code) => setCustomName(code, previousNames[code] ?? ''));
      },
    });
    onClose();
  };

  const valid = preview ? preview.counts.NEW + preview.counts.UPDATE : 0;
  const visibleRows = preview?.rows.filter((r) => !showOnlyIssues || r.errors.length || r.warnings.length) ?? [];
  const summary = (r: NonNullable<ImportPreview['rows'][number]>) =>
    r.rule &&
    [
      r.rule.periodic && t('ruleImport.sumCycle', { days: r.rule.periodic.intervalDays, from: r.rule.periodic.lastOrderedAt.slice(0, 10) }),
      r.rule.minStock !== undefined &&
        (r.rule.targetStock ? t('ruleImport.sumMinTarget', { min: r.rule.minStock, target: r.rule.targetStock }) : t('ruleImport.sumMin', { min: r.rule.minStock })),
      t('ruleImport.sumQty', { qty: r.rule.orderQty }),
      r.customName && t('ruleImport.sumName', { name: r.customName }),
            r.group && `${t('ruleImport.sumGroup', { name: r.group.name })}${r.group.primary ? ' ★' : ''}`,
    ]
      .filter(Boolean)
      .join(' · ');

  const previewBody = !preview ? null : preview.missingColumns.includes('qcode') ? (
    <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">{t('ruleImport.noCodeColumn')}</div>
  ) : (
    <>
      {check.error && <p className="text-rose-600 dark:text-rose-400">{t('importer.checkFailed', { error: check.error })}</p>}
      <div className="flex items-center gap-4 flex-wrap">
        <span className="text-emerald-700 font-bold dark:text-emerald-400">{t('importer.countNew', { n: preview.counts.NEW })}</span>
        <span className="text-blue-600 font-bold dark:text-blue-400">{t('importer.countUpdate', { n: preview.counts.UPDATE })}</span>
        <span className="text-rose-600 font-bold dark:text-rose-400">{t('importer.countError', { n: preview.counts.ERROR })}</span>
        <label className="inline-flex items-center gap-1.5 ml-auto">
          <input type="checkbox" checked={showOnlyIssues} onChange={(e) => setShowOnlyIssues(e.target.checked)} /> {t('importer.onlyIssues')}
        </label>
      </div>
      <table className="w-full">
        <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500 text-left dark:text-slate-400">
          <tr>
            <th className="py-1.5 px-2 w-12">{t('importer.colLine')}</th>
            <th className="py-1.5 px-2 w-28">Q-Code</th>
            <th className="py-1.5 px-2 w-24">{t('importer.colStatus')}</th>
            <th className="py-1.5 px-2">{t('ruleImport.colRule')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {visibleRows.map((r) => (
            <tr key={r.line}>
              <td className="py-1.5 px-2 font-mono tabular-nums text-slate-500 dark:text-slate-400">{r.line}</td>
              <td className="py-1.5 px-2 font-mono font-bold">{r.code || '—'}</td>
              <td className={`py-1.5 px-2 font-bold ${STATUS_STYLE[r.status]}`}>{t(`importer.status${r.status}`)}</td>
              <td className="py-1.5 px-2 space-y-0.5">
                {r.rule && <div className="text-slate-600 dark:text-slate-300">{summary(r)}</div>}
                {r.errors.map((m) => (
                  <div key={m} className="text-rose-600 dark:text-rose-400 flex items-center gap-1">
                    <OctagonX className="w-3 h-3 shrink-0" /> {m}
                  </div>
                ))}
                {r.warnings.map((m) => (
                  <div key={m} className="text-amber-700 dark:text-amber-300 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 shrink-0" /> {m}
                  </div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <fieldset className="space-y-1.5">
        <legend className="font-bold mb-1">{t('ruleImport.mode')}</legend>
        {MODES.map((m) => (
          <label key={m} className="flex items-start gap-2">
            <input type="radio" name="import-mode" checked={mode === m} onChange={() => setMode(m)} className="mt-0.5" />
            <span>
              <b className={m === 'REPLACE' ? 'text-rose-600 dark:text-rose-400' : ''}>{t(`ruleImport.mode${m}`)}</b>{' '}
              <span className="text-slate-500 dark:text-slate-400">– {t(`ruleImport.mode${m}Hint`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {mode === 'REPLACE' && rules.length > 0 && (
        <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
          {t('ruleImport.replaceWarning', { n: rules.filter((r) => !preview.rows.some((row) => row.rule && row.code === r.itemCode)).length })}
        </div>
      )}
    </>
  );

  const hints = Object.fromEntries(RULE_TEMPLATE_LAYOUT.map((c, i) => [i, t(`ruleImport.col.${c.key}`)]));
  return (
    <ImportDialog
      title={t('ruleImport.title')}
      template={{ fileName: stampedFileName('replenishment_rules_template', 'xlsx'), rows: ruleTemplateTable(example), sheet: ruleSheetOptions(example, t('ruleImport.sheetNotice'), hints) }}
      columns={columns}
      notes={<p>{t('ruleImport.notes')}</p>}
      placeholder={RULE_TEMPLATE_LAYOUT.map((c) => c.title).join('\t')}
      text={text}
      onText={setText}
      preview={previewBody}
      status={check.checking ? t('importer.checkingCodes', { n: unknownCodes.length }) : null}
      errorRows={errorRows}
      errorFileName={stampedFileName('replenishment_rules_errors', 'xlsx')}
      applyLabel={t('ruleImport.apply', { n: valid })}
      canApply={valid > 0 && !check.checking}
      onApply={apply}
      onClose={onClose}
    />
  );
};
