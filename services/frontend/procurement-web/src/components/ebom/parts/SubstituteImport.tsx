import React, { useMemo, useState } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { lookupCodes } from '../../../services/ebomApi';
import type { SubstituteGroupFull, SubstituteGroupIn } from '../../../types/ebom';
import type { SubstituteGroup } from '../../../types/replenishment';
import { parseDelimited, stampedFileName } from '../../../utils/csv';
import { SUBSTITUTE_TEMPLATE, previewSubstituteImport, type SubstituteImportGroup } from '../../../utils/substitutes';
import { ImportDialog } from '../../common/ImportDialog';
import { SubstituteImportPreview, substituteErrorRows, substituteImportColumns } from '../../replenishment/SubstituteImportPreview';
import { useEbomQuery } from '../useEbom';
import type { SaveRequest } from './PartGroupsPanel';

/** A group in the shape the file tools of utils/substitutes read and write (import preview, export). */
export const asOldGroup = (g: SubstituteGroupFull): SubstituteGroup => ({
  id: g.id, name: g.name, direction: g.direction, primaryCode: g.primary, codes: g.codes,
  note: g.note || undefined, createdBy: g.created_by, updatedAt: g.updated_at ?? '',
});

/** The groups of the file to save: a new group, or the stored one it extends (with the version read). */
export function importedGroups(valid: readonly SubstituteImportGroup[], groups: readonly SubstituteGroupFull[]): SubstituteGroupIn[] {
  return valid.map((g) => {
    const base = g.targetId ? groups.find((x) => x.id === g.targetId) : undefined;
    return { id: base?.id ?? null, version: base?.version ?? null, name: g.name, direction: g.direction, primary: g.primaryCode, codes: g.codes, note: g.note ?? '' };
  });
}

/**
 * Import a list of interchangeable codes into the substitute groups (as on Suggestions): each group
 * is new or extends the group it shares a name or a code with. Unknown codes are read from EMS first.
 */
export const SubstituteImport: React.FC<{ groups: readonly SubstituteGroupFull[]; onSave: (r: SaveRequest) => void; onClose: () => void }> = ({ groups, onSave, onClose }) => {
  const { t } = useLanguage();
  const [text, setText] = useState('');
  const old = useMemo(() => groups.map(asOldGroup), [groups]);
  const table = useMemo(() => (text.trim() ? parseDelimited(text) : []), [text]);
  const codes = useMemo(() => [...new Set(previewSubstituteImport(table, { lookup: () => true, groups: old }).flatMap((g) => g.codes))].sort(), [table, old]);
  const check = useEbomQuery(codes.length ? (token) => lookupCodes(token, codes) : null, codes.join(','));
  const preview = useMemo(() => {
    const unknown = new Set(check.data?.unknown ?? []);
    return table.length ? previewSubstituteImport(table, { lookup: (c) => !unknown.has(c), groups: old }) : [];
  }, [table, old, check.data]);
  const valid = preview.filter((g) => g.status !== 'ERROR');
  const added = valid.filter((g) => g.status === 'NEW').length;
  const apply = () => onSave({
    title: t('ebomParts.subs.importTitle'),
    changes: { substitute_groups: importedGroups(valid, groups) },
    summary: <p>{t('ebomParts.subs.importSummary', { added, extended: valid.length - added })}</p>,
  });
  return (
    <ImportDialog
      title={t('substituteImport.title')}
      intro={t('substituteImport.intro')}
      template={{ fileName: 'substitute_groups_template.xlsx', rows: SUBSTITUTE_TEMPLATE }}
      columns={substituteImportColumns(t)}
      notes={<><p>{t('substituteImport.noteWide')}</p><p>{t('substituteImport.noteMerge')}</p></>}
      placeholder={'QCAB07457\tQDAB76216\nQCAC06726\tQCAC06729\tQCAC06722'}
      text={text}
      onText={setText}
      preview={<SubstituteImportPreview preview={preview} checkError={check.error || null} />}
      status={check.loading ? t('importer.checkingCodes', { n: codes.length }) : t('substituteImport.canImport', { n: valid.length, total: preview.length })}
      errorRows={substituteErrorRows(table, preview)}
      errorFileName={stampedFileName('substitute_groups_errors', 'xlsx')}
      applyLabel={t('substituteImport.apply', { n: valid.length })}
      canApply={valid.length > 0 && !check.loading && !!check.data}
      onApply={apply}
      onClose={onClose}
    />
  );
};
