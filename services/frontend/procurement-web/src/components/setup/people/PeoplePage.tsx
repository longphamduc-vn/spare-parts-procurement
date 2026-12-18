import React, { useState } from 'react';
import { AlertTriangle, CloudDownload, Download, FileDown, FileSpreadsheet, FileUp, RefreshCw, Save, Trash2, Undo2, Users } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useDownloadTable } from '../../../hooks/useDownloadTable';
import { usePermissions } from '../../../hooks/usePermissions';
import type { Translate } from '../../../i18n/translate';
import type { PersonnelMember, PersonnelRole } from '../../../types/personnel';
import { downloadCsv, stampedFileName } from '../../../utils/csv';
import { PERSONNEL_ROLE_ORDER, personnelRoleLabel } from '../../../utils/permissions';
import { DUTY_FUNCTIONS, type DutyFunction } from '../../../utils/duties';
import { MenuButton, type MenuItem } from '../../common/MenuButton';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import { FindInput } from '../../common/FindInput';
import { FilterChips } from '../../common/FilterChips';
import { SelectionBar, selectionButton } from '../../common/SelectionBar';
import { ReadOnlyNotice } from '../../common/Tabs';
import { buttonClass } from '../../common/Drawer';
import { useToast } from '../../common/Toast';
import type { SectionTabs } from '../sectionTabs';
import { useReportUnsaved } from '../unsavedChanges';
import { lineAsPerson, nodeText, type OrgIndex } from './peopleDraft';
import { PEOPLE_CHIPS, peopleCsvRows, sourceLabel, type PeopleCsvLabels } from './peopleModel';
import { PEOPLE_TEMPLATE, peopleTemplateFile } from './peopleImportFormat';
import { PeopleEmsModal } from './PeopleEmsModal';
import { PeopleGrid } from './PeopleGrid';
import { PeopleImportModal } from './PeopleImportModal';
import { usePeopleEditor, type PeopleEditor } from './usePeopleEditor';
import { usePeopleEmsRefresh } from './usePeopleEmsRefresh';

const csvLabels = (t: Translate, org: OrgIndex): PeopleCsvLabels => ({
  title: (c) => t(`setup.people.csv.${c}`),
  role: (r) => t(`setup.people.role.${r}`, personnelRoleLabel(r)),
  source: (s) => sourceLabel(s, t),
  part: (p) => (p.part ? nodeText(org, p.part) : ''),
  duty: (code) => {
    const [fn, task] = code.split('.');
    return t('setup.people.edit.dutyLabel', { function: t(`setup.people.duty.${fn}`), task: t(`setup.people.task.${task}`) });
  },
});

const isRole = (id: string): id is PersonnelRole => (PERSONNEL_ROLE_ORDER as readonly string[]).includes(id);
const isFunction = (id: string): id is DutyFunction => (DUTY_FUNCTIONS as readonly string[]).includes(id);

const Problem: React.FC<{ text: string; onRetry?: () => void }> = ({ text, onRetry }) => {
  const { t } = useLanguage();
  return (
    <div role="alert" className="flex items-center gap-2 px-3 py-2 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
      <AlertTriangle className="w-4 h-4 shrink-0" />
      <span className="flex-1">{text}</span>
      {onRetry && <button type="button" onClick={onRetry} className="font-semibold hover:underline">{t('setup.retry')}</button>}
    </div>
  );
};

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
          { id: 'template', label: t('setup.menu.template'), icon: icon(FileDown), onSelect: () => download(peopleTemplateFile().fileName, PEOPLE_TEMPLATE, t('setup.people.import.title')) },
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

/** Chips by role, "No process" and "No team" over the people. */
const PeopleChips: React.FC<{ editor: PeopleEditor }> = ({ editor }) => {
  const { t } = useLanguage();
  const label = (id: (typeof PEOPLE_CHIPS)[number]) => (isRole(id) ? t(`setup.people.chip.${id}`, personnelRoleLabel(id)) : isFunction(id) ? t(`setup.people.duty.${id}`) : t(`setup.people.chip.${id}`));
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
      <FilterChips chips={PEOPLE_CHIPS.map((id) => ({ id, label: label(id), count: editor.counts[id] }))} active={editor.chip} onChange={editor.setChip} ariaLabel={t('setup.filters')} />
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
  const [dialog, setDialog] = useState<'ems' | 'import' | null>(null);
  const canEdit = can.editPersonnel;
  const { selected } = editor.selection;
  const exportRows = (rows: readonly PersonnelMember[]) => downloadCsv(stampedFileName('people_export', 'csv'), peopleCsvRows(rows, csvLabels(t, editor.org)));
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
      <Panel className="p-3">
        <FindInput value={editor.find} onChange={editor.setFind} placeholder={t('setup.people.findPlaceholder')} aria-label={t('setup.find')} clearLabel={t('setup.clearFind')} />
      </Panel>
      <Panel className="overflow-hidden">
        <PeopleChips editor={editor} />
        {editor.loadError && <Problem text={t('setup.loadFailed', { error: editor.loadError })} onRetry={() => void editor.reload()} />}
        {editor.saveError && <Problem text={t('setup.people.edit.saveFailed', { error: editor.saveError })} />}
        <PeopleGrid editor={editor} canEdit={canEdit} emptyText={editor.total ? t('setup.people.noMatch') : t('setup.people.empty')} />
      </Panel>
      {canEdit && selected.size > 0 && <Selected editor={editor} onExport={() => exportRows(shown.filter((p) => selected.has(p.id)))} />}
      {dialog === 'ems' && <PeopleEmsModal org={editor.org} onAdd={editor.addFromEms} onClose={() => setDialog(null)} />}
      {dialog === 'import' && <PeopleImportModal onClose={() => setDialog(null)} />}
    </div>
  );
};
