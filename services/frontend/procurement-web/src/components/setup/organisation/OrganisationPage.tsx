import React, { useState } from 'react';
import { AlertTriangle, CloudDownload, Download, FileSpreadsheet, FileUp, Network, Save, Undo2 } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { MenuButton, type MenuItem } from '../../common/MenuButton';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import { FindInput } from '../../common/FindInput';
import { ReadOnlyNotice } from '../../common/Tabs';
import { useToast } from '../../common/Toast';
import { buttonClass } from '../../common/Drawer';
import { useDownloadTable } from '../../../hooks/useDownloadTable';
import { stampedFileName } from '../../../utils/csv';
import type { SectionTabs } from '../sectionTabs';
import { useReportUnsaved } from '../unsavedChanges';
import { OrgTreeEditor } from './OrgTreeEditor';
import { OrgEmsModal } from './OrgEmsModal';
import { OrgImportModal } from './OrgImportModal';
import { OrgViewSwitch } from './orgUi';
import { EXPORT_COLUMNS, exportRows } from './orgDraft';
import { useOrgEditor, type OrgEditor } from './useOrgEditor';

const Problem: React.FC<{ text: string; onRetry?: () => void }> = ({ text, onRetry }) => {
  const { t } = useLanguage();
  return (
    <div role="alert" className="flex items-center gap-2 px-3 py-2 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
      <AlertTriangle className="w-4 h-4 shrink-0" />
      <span className="flex-1">{text}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="font-semibold hover:underline">
          {t('setup.retry')}
        </button>
      )}
    </div>
  );
};

/** Excel: the tree as a file (every column; unsaved changes as shown) and, for editors, the import. */
const ExcelMenu: React.FC<{ editor: OrgEditor; onImport?: () => void }> = ({ editor, onImport }) => {
  const { t } = useLanguage();
  const download = useDownloadTable();
  const rows = exportRows(editor.draft);
  const save = () =>
    download(
      stampedFileName('organisation', 'xlsx'),
      [EXPORT_COLUMNS.map((c) => t(`setup.org.export.${c}`)), ...rows.map((r) => EXPORT_COLUMNS.map((c) => r[c]))],
      t('setup.org.tab'),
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
        onReset={editor.find ? () => editor.setFind('') : undefined}
        actions={
          <>
            <ExcelMenu editor={editor} onImport={canEdit ? () => setImporting(true) : undefined} />
            {canEdit && <EditActions editor={editor} onEms={() => setEmsFor(null)} />}
          </>
        }
      />
      <Panel className="p-3 flex items-center gap-3">
        <div className="flex-1 max-w-md">
          <FindInput value={editor.find} onChange={editor.setFind} placeholder={t('setup.org.findPlaceholder')} aria-label={t('setup.find')} clearLabel={t('setup.clearFind')} />
        </div>
        <OrgViewSwitch value={editor.view} onChange={editor.setView} />
      </Panel>
      <Panel className="overflow-hidden">
        {editor.loadError && <Problem text={t('setup.loadFailed', { error: editor.loadError })} onRetry={() => void editor.reload()} />}
        {editor.saveError && <Problem text={t('setup.org.saveFailed', { error: editor.saveError })} />}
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
