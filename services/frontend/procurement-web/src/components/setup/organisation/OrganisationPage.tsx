import React, { useState } from 'react';
import { CloudDownload, Download, FileSpreadsheet, FileUp, Network, Save, Undo2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { translator } from '../../../i18n/translate';
import { usePermissions } from '../../../hooks/usePermissions';
import { MenuButton, type MenuItem } from '../../common/MenuButton';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import { FindInput } from '../../common/FindInput';
import { FilterChips } from '../../common/FilterChips';
import { HierarchyToolbar } from '../../common/HierarchyPopover';
import { ReadOnlyNotice } from '../../common/Tabs';
import { useToast } from '../../common/Toast';
import { buttonClass } from '../../common/Drawer';
import { useDownloadTable } from '../../../hooks/useDownloadTable';
import { stampedFileName } from '../../../utils/csv';
import { ScopeFilter } from '../ScopeFilter';
import { ProblemBanner } from '../ProblemBanner';
import type { SectionTabs } from '../sectionTabs';
import { useReportUnsaved } from '../unsavedChanges';
import { OrgTreeEditor } from './OrgTreeEditor';
import { OrgEmsModal } from './OrgEmsModal';
import { OrgImportModal } from './OrgImportModal';
import { EXPORT_COLUMNS, exportRows } from './orgDraft';
import { ORG_CHIPS, ORG_HIERARCHY_LEVELS, useOrgEditor, type OrgChip, type OrgEditor } from './useOrgEditor';

/** Excel: the tree as a file (every column; unsaved changes as shown) and, for editors, the import. */
const ExcelMenu: React.FC<{ editor: OrgEditor; onImport?: () => void }> = ({ editor, onImport }) => {
  const { t } = useLanguage();
  const download = useDownloadTable();
  const rows = exportRows(editor.draft);
  const en = translator('en');
  const save = () =>
    download(
      stampedFileName('organisation', 'xlsx'),
      [EXPORT_COLUMNS.map((c) => en(`setup.org.export.${c}`)), ...rows.map((r) => EXPORT_COLUMNS.map((c) => r[c]))],
      en('setup.org.tab'),
      {
        columnHints: true,
        required: [0, 1, 2],
        textCols: [1, 2, 3],
        hints: Object.fromEntries(EXPORT_COLUMNS.map((c, i) => [i, en(`setup.org.import.col.${c}`)])),
      },
    );
  const items: MenuItem[] = [
    { id: 'export', label: t('setup.menu.export'), icon: <Download className="w-3.5 h-3.5" />, onSelect: save, disabled: !rows.length, title: rows.length ? undefined : t('setup.exportEmpty') },
    ...(onImport ? [{ id: 'import', label: t('setup.menu.import'), icon: <FileUp className="w-3.5 h-3.5" />, onSelect: onImport }] : []),
  ];
  return <MenuButton label={t('setup.menu.excel')} icon={<FileSpreadsheet className="w-3.5 h-3.5" />} items={items} />;
};

/** Nodes from EMS, take the changes back, save them: the save is the one primary action. */
const EditActions: React.FC<{ editor: OrgEditor; onEms: () => void }> = ({ editor, onEms }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const blocked = editor.problems.size > 0;
  const save = async () => {
    if (await editor.save()) notify(t('setup.org.saved'));
  };
  return (
    <>
      <button type="button" onClick={onEms} title={t('common.addFromEms')} className={`${buttonClass.secondary} whitespace-nowrap`}>
        <CloudDownload className="w-3.5 h-3.5" /> {t('setup.menu.addEms')}
      </button>
      <button type="button" onClick={editor.discard} disabled={!editor.changes} className={`${buttonClass.secondary} whitespace-nowrap`}>
        <Undo2 className="w-3.5 h-3.5" /> {t('setup.org.discard')}
      </button>
      <button
        type="button"
        onClick={() => void save()}
        disabled={!editor.changes || editor.saving || blocked}
        title={blocked ? t('setup.org.fixFirst') : !editor.changes ? t('setup.org.nothingToSave') : undefined}
        className={`${buttonClass.primary} whitespace-nowrap`}
      >
        <Save className="w-3.5 h-3.5" /> {editor.saving ? t('setup.org.saving') : t('setup.org.save', { count: editor.changes })}
      </button>
    </>
  );
};

/**
 * Settings › Organisation: one tree, Plant › Department › Team › Part › Unit, edited in place.
 * Changes stay on screen until Save sends them in one batch; the server checks the whole tree.
 */
export const OrganisationPage: React.FC<{ sections?: SectionTabs }> = ({ sections }) => {
  const { t } = useLanguage();
  const can = usePermissions();
  const editor = useOrgEditor();
  useReportUnsaved(sections?.active, editor.changes);
  // The server lets a LEC edit their department's nodes and an ADMIN edit every node.
  const canEdit = can.editMasterData || can.editDepartments;
  // The node to add below from EMS; null: plants at the top; undefined: the search is closed.
  const [emsFor, setEmsFor] = useState<string | null | undefined>(undefined);
  const [importing, setImporting] = useState(false);
  const total = editor.draft.nodes.size;
  const emptyText = editor.loading ? t('common.loading') : total === 0 ? t('setup.org.empty') : t('setup.org.noMatch');

  return (
    <div className="space-y-4 w-full max-w-full overflow-hidden text-xs">
      {!canEdit && <ReadOnlyNotice>{t('settings.readOnlyOrg')}</ReadOnlyNotice>}
      <PageToolbar
        tabs={sections?.tabs ?? [{ id: 'organisation', label: t('setup.org.tab'), icon: <Network className="w-4 h-4" /> }]}
        active={sections?.active ?? 'organisation'}
        onChange={sections?.onChange}
        ariaLabel={sections?.ariaLabel}
        count={t('setup.org.count', { total })}
        loading={editor.loading}
        onReset={editor.find || editor.filter.changed || editor.chip !== 'ALL' ? () => (editor.setFind(''), editor.filter.reset(), editor.setChip('ALL')) : undefined}
        actions={
          <>
            <ExcelMenu editor={editor} onImport={canEdit ? () => setImporting(true) : undefined} />
            {canEdit && <EditActions editor={editor} onEms={() => setEmsFor(null)} />}
          </>
        }
      />
      <Panel className="p-3 flex flex-wrap items-center gap-3">
        <div className="w-full sm:flex-1 sm:max-w-md min-w-[220px]">
          <FindInput value={editor.find} onChange={editor.setFind} placeholder={t('setup.org.findPlaceholder')} aria-label={t('setup.find')} clearLabel={t('setup.clearFind')} />
        </div>
        <ScopeFilter filter={editor.filter} />
      </Panel>
      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
          <div className="flex flex-wrap items-center gap-1.5">
            <FilterChips
              chips={ORG_CHIPS.map((id: OrgChip) => ({
                id,
                label:
                  id === 'ALL'
                    ? t('common.all', 'All')
                    : id === 'INACTIVE'
                      ? t('setup.org.chip.inactive', 'Inactive')
                      : id === 'CHANGED'
                        ? t('setup.org.chip.changed', 'Changed')
                        : t(`setup.org.level.${id}`),
                count: editor.counts[id],
              }))}
              active={editor.chip}
              onChange={editor.setChip}
              ariaLabel={t('setup.filters')}
            />
          </div>
          <HierarchyToolbar
            levels={ORG_HIERARCHY_LEVELS.map((id) => ({ id, label: t(`setup.org.level.${id}`) }))}
            config={editor.hierarchyConfig}
            onChange={editor.setHierarchyConfig}
            onReset={editor.resetHierarchy}
            view={editor.view}
            onViewChange={editor.setView}
          />
        </div>
        {editor.loadError && <ProblemBanner text={t('setup.loadFailed', { error: editor.loadError })} onRetry={() => void editor.reload()} />}
        {editor.saveError && <ProblemBanner text={t('setup.org.saveFailed', { error: editor.saveError })} />}
        <OrgTreeEditor editor={editor} canEdit={canEdit} canEditBudget={can.editBudget} emptyText={emptyText} onEms={setEmsFor} />
      </Panel>
      {importing && <OrgImportModal draft={editor.draft} onApply={editor.importRows} onClose={() => setImporting(false)} />}
      {emsFor !== undefined && (
        <OrgEmsModal
          nodes={editor.draft.nodes}
          initialParent={emsFor}
          onAdd={editor.addFromEms}
          onClose={() => setEmsFor(undefined)}
        />
      )}
    </div>
  );
};
