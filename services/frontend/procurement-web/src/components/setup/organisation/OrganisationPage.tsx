import React, { useState } from 'react';
import { AlertTriangle, CloudDownload, Download, FileDown, FileUp, Network } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { downloadCsv, stampedFileName } from '../../../utils/csv';
import type { Translate } from '../../../i18n/translate';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import { FindInput } from '../../common/FindInput';
import { FilterChips } from '../../common/FilterChips';
import { SelectionBar, selectionButton } from '../../common/SelectionBar';
import { ReadOnlyNotice } from '../../common/Tabs';
import { useToast } from '../../common/Toast';
import { buttonClass } from '../../common/Drawer';
import { useDownloadTable } from '../../../hooks/useDownloadTable';
import { DepartmentImportModal } from '../../views/settings/DepartmentImportModal';
import { ORG_CHIPS, orgCsvRows, type OrgRow } from './orgModel';
import { OrgViewSwitch } from './orgUi';
import { OrgTable } from './OrgTable';
import { OrgTree } from './OrgTree';
import { OrgDrawer } from './OrgDrawer';
import { OrgImportModal } from './OrgImportModal';
import { ORG_TEMPLATE, orgTemplateFile } from './orgImportFormat';
import { useOrganisation } from './useOrganisation';
import type { SectionTabs } from '../sectionTabs';

type Org = ReturnType<typeof useOrganisation>;
const CSV_COLUMNS = ['kind', 'name', 'code', 'parent', 'emsDepartment', 'processes', 'budgetCode', 'budgetName', 'emsBudgetCode'] as const;
const csvHeaders = (t: Translate) => CSV_COLUMNS.map((c) => t(`setup.org.csv.${c}`));

const OrgToolbar: React.FC<{ org: Org; sections?: SectionTabs; onImport?: () => void; onEms?: () => void; onExport: () => void }> = ({ org, sections, onImport, onEms, onExport }) => {
  const { t } = useLanguage();
  const download = useDownloadTable();
  return (
    <PageToolbar
      tabs={sections?.tabs ?? [{ id: 'organisation', label: t('setup.org.tab'), icon: <Network className="w-4 h-4" /> }]}
      active={sections?.active ?? 'organisation'}
      onChange={sections?.onChange}
      ariaLabel={sections?.ariaLabel}
      count={t('setup.org.count', { shown: org.rows.length, total: org.total })}
      loading={org.loading}
      onReset={org.reset}
      actions={
        <>
          <button
            type="button"
            onClick={onExport}
            disabled={!org.rows.length}
            title={org.rows.length ? undefined : t('setup.exportEmpty')}
            className={`${buttonClass.secondary} whitespace-nowrap`}
          >
            <Download className="w-3.5 h-3.5" /> {t('common.export')}
          </button>
          {onImport && (
            <>
              <button type="button" onClick={() => download(orgTemplateFile(), ORG_TEMPLATE, t('org.import.title'))} className={`${buttonClass.secondary} whitespace-nowrap`}>
                <FileDown className="w-3.5 h-3.5" /> {t('common.template')}
              </button>
              <button type="button" onClick={onImport} className={`${buttonClass.secondary} whitespace-nowrap`}>
                <FileUp className="w-3.5 h-3.5" /> {t('common.import')}
              </button>
            </>
          )}
          {onEms && (
            <button type="button" onClick={onEms} className={`${buttonClass.secondary} whitespace-nowrap`}>
              <CloudDownload className="w-3.5 h-3.5" /> {t('common.addFromEms')}
            </button>
          )}
        </>
      }
    />
  );
};

/** Chips and view switch, then the table or the tree; a failed load is said, never an empty list. */
const OrgResults: React.FC<{ org: Org; readOnly: boolean }> = ({ org, readOnly }) => {
  const { t } = useLanguage();
  const emptyText = org.loading ? t('common.loading') : org.total === 0 ? t('setup.org.empty') : t('setup.org.noMatch');
  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
        <FilterChips
          chips={ORG_CHIPS.map((id) => ({ id, label: t(`setup.org.chip.${id}`), count: org.counts[id] }))}
          active={org.chip}
          onChange={org.setChip}
          ariaLabel={t('setup.filters')}
        />
        <OrgViewSwitch value={org.view} onChange={org.setView} />
      </div>
      {org.loadError && (
        <div role="alert" className="flex items-center gap-2 px-3 py-2 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{t('setup.loadFailed', { error: org.loadError })}</span>
          <button type="button" onClick={() => void org.reload()} className="font-semibold hover:underline">
            {t('setup.retry')}
          </button>
        </div>
      )}
      {org.view === 'tree' ? (
        <OrgTree nodes={org.shownTree} onOpen={org.open} emptyText={emptyText} />
      ) : (
        <OrgTable rows={org.rows} onOpen={org.open} selection={readOnly ? undefined : org.selection} emptyText={emptyText} />
      )}
    </Panel>
  );
};

/**
 * Settings › Organisation in the Part lookup layout: toolbar, find, chips with a Table / Tree
 * switch, a drawer per team, part or unit, and the paste import that replaces the organisation.
 * Data and permissions come from the contexts; `sections` puts the screen's section tabs on the toolbar.
 */
export const OrganisationPage: React.FC<{ sections?: SectionTabs }> = ({ sections }) => {
  const { t } = useLanguage();
  const can = usePermissions();
  const notify = useToast();
  const org = useOrganisation();
  const [modal, setModal] = useState<'import' | 'ems' | null>(null);
  const readOnly = !can.editMasterData && !can.editBudget && !can.importOrg;
  const { selected } = org.selection;
  const exportRows = (rows: readonly OrgRow[]) => downloadCsv(stampedFileName('organisation_export', 'csv'), orgCsvRows(rows, csvHeaders(t), (k) => t(`setup.org.kind.${k}`)));

  return (
    <div className="space-y-4 w-full max-w-full overflow-hidden text-xs">
      {readOnly && <ReadOnlyNotice>{t('settings.readOnlyOrg')}</ReadOnlyNotice>}
      <OrgToolbar
        org={org}
        sections={sections}
        onImport={can.importOrg ? () => setModal('import') : undefined}
        onEms={can.editMasterData ? () => setModal('ems') : undefined}
        onExport={() => exportRows(org.rows)}
      />
      <Panel className="p-3">
        <FindInput value={org.find} onChange={org.setFind} placeholder={t('setup.org.findPlaceholder')} aria-label={t('setup.find')} clearLabel={t('setup.clearFind')} />
      </Panel>
      <OrgResults org={org} readOnly={readOnly} />

      {!readOnly && selected.size > 0 && (
        <SelectionBar count={selected.size} onClear={org.selection.clear}>
          <button type="button" onClick={() => exportRows(org.rows.filter((r) => selected.has(r.id)))} className={selectionButton.secondary}>
            <Download className="w-3.5 h-3.5" /> {t('common.export')}
          </button>
        </SelectionBar>
      )}
      {org.openNode && (
        <OrgDrawer
          key={org.openNode.id}
          row={org.openNode}
          ownProcesses={org.ownProcesses}
          processOptions={org.processes}
          canEditBudget={can.editBudget}
          canEditProcesses={can.editMasterData}
          onSaveBudget={org.saveOpenBudget}
          onSaveProcesses={org.saveOpenProcesses}
          lookups={org.lookups}
          onClose={org.close}
        />
      )}
      {modal === 'import' && <OrgImportModal onClose={() => setModal(null)} />}
      {modal === 'ems' && <DepartmentImportModal onClose={() => setModal(null)} onDone={(msg) => notify(msg)} />}
    </div>
  );
};
