import React, { useState } from 'react';
import { CloudDownload, Download, FileDown, FileSpreadsheet, FileUp, RefreshCw, Save, Trash2, Undo2, Users } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { translator } from '../../../i18n/translate';
import { useDownloadTable } from '../../../hooks/useDownloadTable';
import { usePermissions } from '../../../hooks/usePermissions';
import type { Translate } from '../../../i18n/translate';
import type { PersonnelMember, PersonnelRole } from '../../../types/personnel';
import { stampedFileName } from '../../../utils/csv';
import { PERSONNEL_ROLE_ORDER, personnelRoleLabel } from '../../../utils/permissions';
import { DUTY_FUNCTIONS, type DutyFunction } from '../../../utils/duties';
import { MenuButton, type MenuItem } from '../../common/MenuButton';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import { FindInput } from '../../common/FindInput';
import { FilterChips } from '../../common/FilterChips';
import { HierarchyToolbar, useTableHierarchy, type HierarchyLevelOption } from '../../common/HierarchyPopover';
import { SelectionBar, selectionButton } from '../../common/SelectionBar';
import { ReadOnlyNotice } from '../../common/Tabs';
import { buttonClass } from '../../common/Drawer';
import { useToast } from '../../common/Toast';
import { ScopeFilter } from '../ScopeFilter';
import { ProblemBanner } from '../ProblemBanner';
import type { SectionTabs } from '../sectionTabs';
import { useReportUnsaved } from '../unsavedChanges';
import { lineAsPerson, nodeText, type OrgIndex } from './peopleDraft';
import { PEOPLE_CHIPS, peopleCsvRows, sourceLabel, type PeopleCsvLabels } from './peopleModel';
import { mergeSheetOptionsFromColumns } from '../../common/ImportDialog';
import { PEOPLE_IMPORT_COLUMNS, PEOPLE_IMPORT_KEYS, peopleTemplateFile } from './peopleImportFormat';
import { PeopleEmsModal } from './PeopleEmsModal';
import { PeopleGrid } from './PeopleGrid';
import { dutyLabel } from './peopleCells';
import { PeopleImportModal } from './PeopleImportModal';
import { usePeopleEditor, type PeopleEditor } from './usePeopleEditor';
import { usePeopleEmsRefresh } from './usePeopleEmsRefresh';

const csvLabels = (t: Translate, org: OrgIndex): PeopleCsvLabels => ({
  title: (c) => t(`setup.people.csv.${c}`),
  role: (r) => t(`setup.people.role.${r}`, personnelRoleLabel(r)),
  source: (s) => sourceLabel(s, t),
  part: (p) => (p.part ? nodeText(org, p.part) : ''),
  duty: (code) => dutyLabel(code, t),
});

const isRole = (id: string): id is PersonnelRole => (PERSONNEL_ROLE_ORDER as readonly string[]).includes(id);
const isFunction = (id: string): id is DutyFunction => (DUTY_FUNCTIONS as readonly string[]).includes(id);

/** Discard the changes, save them: the save is the one primary action. */
const SaveActions: React.FC<{ editor: PeopleEditor }> = ({ editor }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const save = async () => {
    if (await editor.save()) notify(t('setup.people.edit.saved'));
  };
  return (
    <>
      <button type="button" onClick={editor.discard} disabled={!editor.changes} title={!editor.changes ? t('setup.org.nothingToSave') : undefined} className={`${buttonClass.secondary} whitespace-nowrap`}>
        <Undo2 className="w-3.5 h-3.5" /> {t('setup.org.discard')}
      </button>
      <button
        type="button"
        onClick={() => void save()}
        disabled={!editor.changes || editor.saving}
        title={!editor.changes ? t('setup.org.nothingToSave') : undefined}
        className={`${buttonClass.primary} whitespace-nowrap`}
      >
        <Save className="w-3.5 h-3.5" /> {editor.saving ? t('setup.org.saving') : t('setup.org.save', { count: editor.changes })}
      </button>
    </>
  );
};

interface ToolbarProps {
  editor: PeopleEditor;
  canEdit: boolean;
  onExport: () => void;
  onDialog: (dialog: 'ems' | 'import') => void;
}

/** Excel (export, template, import) and EMS (add, refresh) as two menus, then discard and save. */
const PeopleActions: React.FC<ToolbarProps> = ({ editor, canEdit, onExport, onDialog }) => {
  const { t } = useLanguage();
  const { session } = useAuth();
  const download = useDownloadTable();
  const refresh = usePeopleEmsRefresh(canEdit);
  const icon = (Icon: typeof Download) => <Icon className="w-3.5 h-3.5" />;
  const empty = !editor.rows.length;
  const excel: MenuItem[] = [
    { id: 'export', label: t('setup.menu.export'), icon: icon(Download), onSelect: onExport, disabled: empty, title: empty ? t('setup.exportEmpty') : undefined },
    ...(canEdit
      ? [
          { id: 'template', label: t('setup.menu.template'), icon: icon(FileDown), onSelect: () => {
        const tpl = peopleTemplateFile();
        const cols = PEOPLE_IMPORT_COLUMNS.map((title, i) => ({
          title,
          required: i < 3,
          values: t(`setup.people.import.col.${PEOPLE_IMPORT_KEYS[i]}`),
        }));
        download(tpl.fileName, tpl.rows, t('setup.people.import.title'), mergeSheetOptionsFromColumns(cols, tpl.sheet));
      } },
          { id: 'import', label: t('setup.menu.import'), icon: icon(FileUp), onSelect: () => onDialog('import') },
        ]
      : []),
  ];
  const ems: MenuItem[] = [
    ...(session ? [{ id: 'add', label: t('setup.menu.add'), icon: icon(CloudDownload), onSelect: () => onDialog('ems') }] : []),
    ...(refresh.refresh ? [{ id: 'refresh', label: t('setup.menu.refresh'), icon: icon(RefreshCw), onSelect: () => void refresh.refresh?.(), disabled: refresh.busy }] : []),
  ];
  return (
    <>
      <MenuButton label={t('setup.menu.excel')} icon={icon(FileSpreadsheet)} items={excel} />
      {canEdit && ems.length > 0 && <MenuButton label={t('setup.menu.ems')} icon={icon(CloudDownload)} items={ems} />}
      {canEdit && <SaveActions editor={editor} />}
    </>
  );
};

export const PEOPLE_HIERARCHY_LEVELS = ['team', 'part', 'role', 'process'] as const;
export type PeopleHierarchyLevel = (typeof PEOPLE_HIERARCHY_LEVELS)[number];

/** Chips by role, "No process" and "No team" over the people, plus optional Hierarchy + Table | Tree. */
const PeopleChips: React.FC<{
  editor: PeopleEditor;
  hierarchy: ReturnType<typeof useTableHierarchy<PeopleHierarchyLevel>>;
}> = ({ editor, hierarchy }) => {
  const { t } = useLanguage();
  const label = (id: (typeof PEOPLE_CHIPS)[number]) => (isRole(id) ? t(`setup.people.chip.${id}`, personnelRoleLabel(id)) : isFunction(id) ? t(`setup.people.duty.${id}`) : t(`setup.people.chip.${id}`));
  const levels: HierarchyLevelOption<PeopleHierarchyLevel>[] = [
    { id: 'team', label: t('setup.people.edit.col.place', 'Team'), hidden: Boolean(editor.filter.scope.team) },
    { id: 'part', label: t('hierarchy.level.part') },
    { id: 'role', label: t('setup.people.col.role', 'Role') },
    { id: 'process', label: t('setup.people.col.processes', 'Process'), hidden: Boolean(editor.filter.scope.process) },
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
      <FilterChips chips={PEOPLE_CHIPS.map((id) => ({ id, label: label(id), count: editor.counts[id] }))} active={editor.chip} onChange={editor.setChip} ariaLabel={t('setup.filters')} />
      <HierarchyToolbar
        levels={levels}
        config={hierarchy.config}
        onChange={hierarchy.setConfig}
        onReset={hierarchy.resetConfig}
        view={hierarchy.view}
        onViewChange={hierarchy.setView}
      />
    </div>
  );
};

/** The ticked rows: export them, or mark them for deletion (until Save). */
const Selected: React.FC<{ editor: PeopleEditor; onExport: () => void }> = ({ editor, onExport }) => {
  const { t } = useLanguage();
  const { selected, clear } = editor.selection;
  const remove = () => {
    editor.remove([...selected]);
    clear();
  };
  return (
    <SelectionBar count={selected.size} onClear={clear}>
      <button type="button" onClick={onExport} className={selectionButton.secondary}>
        <Download className="w-3.5 h-3.5" /> {t('common.export')}
      </button>
      <button type="button" onClick={remove} className={selectionButton.danger}>
        <Trash2 className="w-3.5 h-3.5" /> {t('common.delete')}
      </button>
    </SelectionBar>
  );
};

/** Tree grouping of the people; a level the scope filter already fixes is left out. */
function usePeopleHierarchy(scope: { team: string; process: string }) {
  const hiddenLevels: PeopleHierarchyLevel[] = [
    ...(scope.team ? (['team'] as const) : []),
    ...(scope.process ? (['process'] as const) : []),
  ];
  return useTableHierarchy<PeopleHierarchyLevel>('setup:people:hierarchy', PEOPLE_HIERARCHY_LEVELS, ['team', 'part'], 'table', hiddenLevels);
}

/**
 * Settings › People: one row per person, team, part, role, processes, active and notes edited in
 * place. Changes (people added from EMS and deletions too) stay on screen until Save sends them
 * in one batch; the server checks every row against the organisation.
 */
export const PeoplePage: React.FC<{ sections?: SectionTabs }> = ({ sections }) => {
  const { t } = useLanguage();
  const can = usePermissions();
  const editor = usePeopleEditor();
  useReportUnsaved(sections?.active, editor.changes);
  const hierarchy = usePeopleHierarchy(editor.filter.scope);
  const [dialog, setDialog] = useState<'ems' | 'import' | null>(null);
  const download = useDownloadTable();
  const canEdit = can.editPersonnel;
  const { selected } = editor.selection;
  const en = translator('en');
  const exportRows = (rows: readonly PersonnelMember[]) => {
    const table = peopleCsvRows(rows, csvLabels(en, editor.org));
    const hints = Object.fromEntries((table[0] ?? []).map((h, i) => [i, `Exported column: ${h}`]));
    download(stampedFileName('people_export', 'xlsx'), table, en('setup.people.tab'), { columnHints: true, hints, textCols: [0] });
  };
  const shown = editor.rows.map(lineAsPerson);

  return (
    <div className="space-y-4 w-full max-w-full overflow-hidden text-xs">
      {!canEdit && <ReadOnlyNotice>{t('setup.people.readOnly')}</ReadOnlyNotice>}
      <PageToolbar
        tabs={sections?.tabs ?? [{ id: 'people', label: t('setup.people.tab'), icon: <Users className="w-4 h-4" /> }]}
        active={sections?.active ?? 'people'}
        onChange={sections?.onChange}
        ariaLabel={sections?.ariaLabel}
        count={t('setup.people.count', { shown: editor.rows.length, total: editor.total })}
        onReset={editor.reset}
        actions={<PeopleActions editor={editor} canEdit={canEdit} onExport={() => exportRows(shown)} onDialog={setDialog} />}
      />
      <Panel className="p-3 flex flex-wrap items-center gap-3">
        <div className="w-full sm:flex-1 sm:max-w-md min-w-[220px]">
          <FindInput value={editor.find} onChange={editor.setFind} placeholder={t('setup.people.findPlaceholder')} aria-label={t('setup.find')} clearLabel={t('setup.clearFind')} />
        </div>
        <ScopeFilter filter={editor.filter} />
      </Panel>
      <Panel className="overflow-hidden">
        <PeopleChips editor={editor} hierarchy={hierarchy} />
        {editor.loadError && <ProblemBanner text={t('setup.loadFailed', { error: editor.loadError })} onRetry={() => void editor.reload()} />}
        {editor.saveError && <ProblemBanner text={t('setup.people.edit.saveFailed', { error: editor.saveError })} />}
        <PeopleGrid editor={editor} canEdit={canEdit} hierarchy={hierarchy} emptyText={editor.total ? t('setup.people.noMatch') : t('setup.people.empty')} />
      </Panel>
      {canEdit && selected.size > 0 && <Selected editor={editor} onExport={() => exportRows(shown.filter((p) => selected.has(p.id)))} />}
      {dialog === 'ems' && <PeopleEmsModal org={editor.org} onAdd={editor.addFromEms} onClose={() => setDialog(null)} />}
      {dialog === 'import' && <PeopleImportModal onClose={() => setDialog(null)} />}
    </div>
  );
};
