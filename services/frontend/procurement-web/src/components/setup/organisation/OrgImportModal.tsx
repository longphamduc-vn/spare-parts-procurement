import React, { useMemo } from 'react';
import { useLanguage } from '../../../context/LanguageContext';
import { ImportDialog, type ImportColumnHelp } from '../../common/ImportDialog';
import { ORG_COLUMNS, ORG_TEMPLATE, ORG_TEMPLATE_FILE, orgErrorRows } from './orgImportFormat';
import { OrgImportPreview } from './OrgImportPreview';
import { useOrgImport } from './useOrgImport';

const COLUMN_KEYS = ['department', 'team', 'part', 'unit', 'process', 'budgetTeam'] as const;

/**
 * Paste or import the organisation (Department › Team › Part › Unit › Process, Budget Team); after
 * a preview and a confirm it replaces the stored organisation (docs/plans/org-structure-plan.md).
 */
export const OrgImportModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useLanguage();
  const imp = useOrgImport(onClose);
  const { paste, current, reports, errorCount } = imp;

  const columns: ImportColumnHelp[] = ORG_COLUMNS.map((title, i) => ({
    title,
    required: i === 1,
    values: t(`org.import.col.${COLUMN_KEYS[i]}`),
  }));
  const errorRows = useMemo(() => orgErrorRows(paste, reports, t), [paste, reports, t]);
  const warnings = reports.filter((r) => r.warnings.length).length;

  return (
    <ImportDialog
      title={t('org.import.title')}
      intro={t('org.import.intro')}
      template={{ fileName: ORG_TEMPLATE_FILE, rows: ORG_TEMPLATE }}
      columns={columns}
      notes={
        <>
          <p>{t('org.import.noteExact')}</p>
          <p>{t('org.import.noteReplace')}</p>
        </>
      }
      placeholder={ORG_TEMPLATE.map((r) => r.join('\t')).join('\n')}
      text={imp.text}
      onText={imp.setText}
      preview={<OrgImportPreview imp={imp} />}
      status={current?.result ? t('org.import.status', { rows: paste.rows.length, errors: errorCount, warnings }) : undefined}
      errorRows={errorRows}
      errorFileName="organisation_errors.xlsx"
      applyLabel={imp.applying ? t('org.import.applying') : t('org.import.apply')}
      canApply={imp.canApply}
      onApply={() => void imp.apply()}
      onClose={onClose}
    />
  );
};
