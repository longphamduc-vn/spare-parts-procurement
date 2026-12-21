import React, { useMemo, useState } from 'react';
import { useProcurement } from '../../context/ProcurementContext';
import { newId, useReplenishment } from '../../context/ReplenishmentContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../common/Toast';
import { ImportDialog } from '../common/ImportDialog';
import { lookupQCode } from '../../data/nexacroItems';
import { useItemCheck } from '../../hooks/useItemCheck';
import { parseDelimited, stampedFileName } from '../../utils/csv';
import type { SubstituteGroup } from '../../types/replenishment';
import { SUBSTITUTE_TEMPLATE, previewSubstituteImport } from '../../utils/substitutes';
import { SubstituteImportPreview, substituteErrorRows, substituteImportColumns } from './SubstituteImportPreview';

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

  const errorRows = useMemo(() => substituteErrorRows(table, preview), [table, preview]);
  const columns = substituteImportColumns(t);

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
      placeholder={'Primary Q-Code\tSubstitute Q-Codes\nQCAB07457\tQDAB76216, QDAB76217\nQCAC06726\tQCAC06729'}
      text={text}
      onText={setText}
      preview={<SubstituteImportPreview preview={preview} checkError={check.error} />}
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
