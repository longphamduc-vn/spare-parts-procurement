import React, { useState } from 'react';
import { CloudDownload, Contact, Download, FileSpreadsheet, Mail, RefreshCw, Save, Trash2, Undo2 } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { translator } from '../../../i18n/translate';
import { usePermissions } from '../../../hooks/usePermissions';
import { useDownloadTable } from '../../../hooks/useDownloadTable';
import { stampedFileName } from '../../../utils/csv';
import { MenuButton, type MenuItem } from '../../common/MenuButton';
import { PageToolbar } from '../../common/PageToolbar';
import { Panel } from '../../common/Panel';
import { FindInput } from '../../common/FindInput';
import { FilterChips } from '../../common/FilterChips';
import { ChipStrip } from '../../common/FilterBar';
import { SelectionBar, selectionButton } from '../../common/SelectionBar';
import { ReadOnlyNotice } from '../../common/Tabs';
import { buttonClass } from '../../common/Drawer';
import { useToast } from '../../common/Toast';
import { ProblemBanner } from '../ProblemBanner';
import type { SectionTabs } from '../sectionTabs';
import { useReportUnsaved } from '../unsavedChanges';
import { dutyLabel } from '../people/peopleCells';
import { CONTACT_CHIPS, contactCsvRows, type ContactLine } from './contactsDraft';
import { ContactEmsModal } from './ContactEmsModal';
import { ContactsGrid } from './ContactsGrid';
import { MailSettingsDrawer } from './MailSettingsDrawer';
import { useContactsEditor, type ContactsEditor } from './useContactsEditor';
import { useContactsEmsRefresh } from './useContactsEmsRefresh';

type Dialog = 'ems' | 'mail' | null;
const SECONDARY = `${buttonClass.secondary} whitespace-nowrap`;

/** Discard the changes, save them: the save is the one primary action. */
const SaveActions: React.FC<{ editor: ContactsEditor }> = ({ editor }) => {
  const { t } = useLanguage();
  const notify = useToast();
  const save = async () => {
    if (await editor.save()) notify(t('sourcing.setup.edit.saved'));
  };
  const none = !editor.changes ? t('setup.org.nothingToSave') : undefined;
  return (
    <>
      <button type="button" onClick={editor.discard} disabled={!editor.changes} title={none} className={SECONDARY}>
        <Undo2 className="w-3.5 h-3.5" /> {t('setup.org.discard')}
      </button>
      <button type="button" onClick={() => void save()} disabled={!editor.changes || editor.saving} title={none} className={`${buttonClass.primary} whitespace-nowrap`}>
        <Save className="w-3.5 h-3.5" /> {editor.saving ? t('setup.org.saving') : t('setup.org.save', { count: editor.changes })}
      </button>
    </>
  );
};

interface ActionsProps {
  editor: ContactsEditor;
  canEdit: boolean;
  onExport: () => void;
  onDialog: (dialog: Exclude<Dialog, null>) => void;
}

/** Excel (export: contacts are added from EMS and edited in place) and EMS (add, refresh) as two menus, Mail, then discard and save. */
const ContactsActions: React.FC<ActionsProps> = ({ editor, canEdit, onExport, onDialog }) => {
  const { t } = useLanguage();
  const { session } = useAuth();
  const refresh = useContactsEmsRefresh(canEdit, editor.reload);
  const icon = (Icon: typeof Download) => <Icon className="w-3.5 h-3.5" />;
  const empty = !editor.rows.length;
  const excel: MenuItem[] = [
    { id: 'export', label: t('setup.menu.export'), icon: icon(Download), onSelect: onExport, disabled: empty, title: empty ? t('setup.exportEmpty') : undefined },
  ];
  const ems: MenuItem[] = [
    ...(session ? [{ id: 'add', label: t('setup.menu.add'), icon: icon(CloudDownload), onSelect: () => onDialog('ems') }] : []),
    ...(refresh.refresh ? [{ id: 'refresh', label: t('setup.menu.refresh'), icon: icon(RefreshCw), onSelect: () => void refresh.refresh?.(), disabled: refresh.busy }] : []),
  ];
  return (
    <>
      <MenuButton label={t('setup.menu.excel')} icon={icon(FileSpreadsheet)} items={excel} />
      {canEdit && ems.length > 0 && <MenuButton label={t('setup.menu.ems')} icon={icon(CloudDownload)} items={ems} />}
      <button type="button" onClick={() => onDialog('mail')} className={SECONDARY}>
        {icon(Mail)} {t('sourcing.setup.mail')}
      </button>
      {canEdit && <SaveActions editor={editor} />}
    </>
  );
};

/** The ticked rows: export them, or mark them for deletion (until Save). */
const Selected: React.FC<{ editor: ContactsEditor; onExport: () => void }> = ({ editor, onExport }) => {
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
 * Settings › Contacts: the people LEC mails (Purchaser, Cost, Master Code tasks), one row per
 * person as on People; changes stay on screen until Save sends them.
 */
export const ContactsPage: React.FC<{ sections?: SectionTabs }> = ({ sections }) => {
  const { t } = useLanguage();
  const canEdit = usePermissions().editSourcing;
  const editor = useContactsEditor();
  useReportUnsaved(sections?.active, editor.changes);
  const download = useDownloadTable();
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);
  const { selected } = editor.selection;
  const en = translator('en');
  const exportRows = (lines: readonly ContactLine[]) => {
    const table = contactCsvRows(lines, (c) => en(`sourcing.setup.csv.${c}`), (code) => dutyLabel(code, en));
    const hints = Object.fromEntries((table[0] ?? []).map((h, i) => [i, `Contact field: ${h}.`]));
    download(stampedFileName('contacts_export', 'xlsx'), table, en('sourcing.setup.tab'), { columnHints: true, hints, textCols: [0] });
  };
  const emptyText = editor.loading ? t('common.loading') : editor.total ? t('sourcing.setup.noMatch') : t('sourcing.setup.empty');

  return (
    <div className="space-y-4 w-full max-w-full overflow-hidden text-xs">
      {!canEdit && <ReadOnlyNotice>{t('sourcing.setup.readOnly')}</ReadOnlyNotice>}
      <PageToolbar
        tabs={sections?.tabs ?? [{ id: 'contacts', label: t('sourcing.setup.tab'), icon: <Contact className="w-4 h-4" /> }]}
        active={sections?.active ?? 'contacts'}
        onChange={sections?.onChange}
        ariaLabel={sections?.ariaLabel}
        count={t('sourcing.setup.count', { shown: editor.rows.length, total: editor.total })}
        onReset={editor.reset}
        actions={<ContactsActions editor={editor} canEdit={canEdit} onExport={() => exportRows(editor.rows)} onDialog={setDialog} />}
      />
      <Panel className="p-3">
        <FindInput value={editor.find} onChange={editor.setFind} placeholder={t('sourcing.setup.findPlaceholder')} aria-label={t('setup.find')} clearLabel={t('setup.clearFind')} />
      </Panel>
      <Panel className="overflow-hidden">
        <ChipStrip>
          <FilterChips chips={CONTACT_CHIPS.map((id) => ({ id, label: t(`sourcing.setup.chip.${id}`), count: editor.counts[id] }))} active={editor.chip} onChange={editor.setChip} ariaLabel={t('setup.filters')} />
        </ChipStrip>
        {editor.loadError && <ProblemBanner text={t('setup.loadFailed', { error: editor.loadError })} onRetry={() => void editor.reload()} />}
        {editor.errors.size > 0 && <ProblemBanner text={t('sourcing.setup.edit.saveFailed', { n: editor.errors.size })} />}
        <ContactsGrid editor={editor} canEdit={canEdit} emptyText={emptyText} />
      </Panel>
      {canEdit && selected.size > 0 && <Selected editor={editor} onExport={() => exportRows(editor.rows.filter((l) => selected.has(l.key)))} />}
      {dialog === 'mail' && <MailSettingsDrawer canEdit={canEdit} onClose={close} />}
      {dialog === 'ems' && <ContactEmsModal existing={editor.contacts} onAdd={editor.saveMany} onClose={close} />}
    </div>
  );
};
